import bcrypt from 'bcryptjs';
import { Kind, type ValueNode } from 'graphql';
import { Types } from 'mongoose';
import nodemailer from 'nodemailer';
import connectDB from '@/utils/db';
import { User } from '@/models/user';
import { Product } from '@/models/product';
import { Purchase } from '@/models/purchase';
import { Workout } from '@/models/workout';
import { issueOtp, verifyAndConsumeOtp } from '@/lib/otp';
import { getEmailConfig, isProduction } from '@/lib/config';
import { isRateLimited } from '@/lib/rate-limit';
import { ensureProductsSeeded } from '@/lib/catalog';
import { getCached, invalidateCache } from '@/lib/redis';
import {
  calculatePercentile,
  calculateWorkoutReward,
  MAX_ACTIVE_SECONDS_PER_SUBMISSION,
  MAX_DAILY_REPS,
  MAX_REPS_PER_SUBMISSION,
} from '@/lib/rewards';
import { getMetForExercise } from '@/lib/activity-met';
import {
  CHALLENGES,
  getChallengeById,
  isChallengeComplete,
  SUPPORTED_EXERCISES,
  type SupportedExercise,
} from '@/lib/challenges';
import { evaluateChallenges } from '@/lib/challenge-progress';
import {
  isRecord,
  normalizeEmail,
  parsePositiveInteger,
  validateName,
  validateOtp,
  validatePassword,
  validatePoseKeypoints,
  validateWeightKg,
  type PoseKeypointInput,
} from '@/lib/validation';
import { logError, logInfo } from '@/lib/logger';
import type { GraphQLContext } from '@/lib/graphql/context';
import {
  badInputError,
  conflictError,
  createGraphQLError,
  forbiddenError,
  internalServerError,
  notFoundError,
  rateLimitedError,
  serviceUnavailableError,
} from '@/lib/graphql/errors';

const DEFAULT_LEADERBOARD_LIMIT = 5;
const MAX_LEADERBOARD_LIMIT = 50;
const MAX_CUSTOM_POSES = 50;

function createTransporter(emailConfig: NonNullable<ReturnType<typeof getEmailConfig>>) {
  return nodemailer.createTransport({
    host: emailConfig.host,
    port: emailConfig.port,
    secure: emailConfig.secure,
    requireTLS: emailConfig.requireTLS,
    auth: {
      user: emailConfig.user,
      pass: emailConfig.pass,
    },
  });
}

function rethrowKnownError(error: unknown, fallbackMessage: string, logLabel: string): never {
  if (
    error instanceof Error &&
    isRecord((error as { extensions?: unknown }).extensions) &&
    typeof (error as { extensions?: Record<string, unknown> }).extensions?.code === 'string'
  ) {
    throw error;
  }
  logError(logLabel, error);
  throw internalServerError(fallbackMessage);
}

export const resolvers = {
  DateTime: {
    serialize(value: Date | string | number): string {
      const date = value instanceof Date ? value : new Date(value);
      if (Number.isNaN(date.getTime())) {
        throw badInputError('Invalid DateTime value');
      }
      return date.toISOString();
    },
    parseValue(value: unknown): Date {
      if (typeof value !== 'string' && typeof value !== 'number' && !(value instanceof Date)) {
        throw badInputError('Invalid DateTime input');
      }
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) {
        throw badInputError('Invalid DateTime input');
      }
      return date;
    },
    parseLiteral(ast: ValueNode): Date {
      if (ast.kind !== Kind.STRING && ast.kind !== Kind.INT) {
        throw badInputError('Invalid DateTime literal');
      }
      const date = new Date(ast.kind === Kind.INT ? Number(ast.value) : ast.value);
      if (Number.isNaN(date.getTime())) {
        throw badInputError('Invalid DateTime literal');
      }
      return date;
    },
  },

  Query: {
    health: () => ({
      status: 'ok',
      timestamp: new Date(),
    }),

    me: async (_parent: unknown, _args: unknown, ctx: GraphQLContext) => {
      try {
        const user = await ctx.requireUser();
        await connectDB();

        const [higherRankedUsers, lowerRankedUsers, totalUsers] = await Promise.all([
          User.countDocuments({ points: { $gt: user.points } }),
          User.countDocuments({ points: { $lt: user.points } }),
          User.countDocuments(),
        ]);

        return {
          id: user._id.toString(),
          name: user.name ?? null,
          email: user.email,
          points: user.points ?? 0,
          calories: user.calories ?? 0,
          tokens: user.token ?? 0,
          weightKg: user.weightKg ?? null,
          rank: higherRankedUsers + 1,
          totalUsers,
          percentile: calculatePercentile(totalUsers, lowerRankedUsers),
        };
      } catch (error) {
        rethrowKnownError(error, 'Failed to fetch user data', 'Error fetching user rank');
      }
    },

    leaderboard: async (
      _parent: unknown,
      args: { limit?: number | null },
      ctx: GraphQLContext
    ) => {
      try {
        await ctx.requireUser();
        const requestedLimit = args.limit ?? DEFAULT_LEADERBOARD_LIMIT;
        const limit = Math.max(1, Math.min(MAX_LEADERBOARD_LIMIT, Math.trunc(requestedLimit)));

        return await getCached(
          `leaderboard:top:v2:${limit}`,
          async () => {
            await connectDB();
            const users = await User.find({})
              .select('name points createdAt image')
              .sort({ points: -1, createdAt: 1 })
              .limit(limit)
              .lean();

            return users.map((u) => ({
              id: String(u._id),
              name: u.name || 'Anonymous',
              points: u.points || 0,
              createdAt: u.createdAt ?? null,
              image: u.image ?? null,
            }));
          },
          60
        );
      } catch (error) {
        rethrowKnownError(error, 'Failed to fetch top users', 'Error fetching top users');
      }
    },

    products: async (_parent: unknown, _args: unknown, ctx: GraphQLContext) => {
      try {
        await ctx.requireUser();
        await connectDB();
        await ensureProductsSeeded();

        const rows = await Product.find({ active: true })
          .select('slug name description price image features')
          .sort({ price: 1 })
          .lean();

        return rows.map((p) => ({
          id: String(p._id),
          slug: p.slug,
          name: p.name,
          description: p.description,
          price: p.price,
          image: p.image ?? null,
          features: p.features || [],
        }));
      } catch (error) {
        rethrowKnownError(error, 'Unable to load products', 'Failed to load products');
      }
    },

    myPoses: async (_parent: unknown, _args: unknown, ctx: GraphQLContext) => {
      try {
        const user = await ctx.requireUser();
        const poses = user.customPoses || [];
        return poses.map((pose, index) => {
          const doc = pose as typeof pose & { _id?: Types.ObjectId };
          return {
            id: doc._id ? doc._id.toString() : `pose-${index}`,
            name: pose.name ?? null,
            keypoints: pose.keypoints,
            createdAt: pose.createdAt,
          };
        });
      } catch (error) {
        rethrowKnownError(error, 'Unable to retrieve poses', 'Error retrieving poses');
      }
    },

    challenges: async (_parent: unknown, _args: unknown, ctx: GraphQLContext) => {
      try {
        const user = await ctx.requireUser();
        await connectDB();

        const startedChallenges = user.challenges || [];
        let workouts: Array<{ exercise: SupportedExercise; reps: number; createdAt: Date }> = [];

        if (startedChallenges.length > 0) {
          const earliestStart = new Date(
            Math.min(...startedChallenges.map((c) => new Date(c.startedAt).getTime()))
          );
          workouts = await Workout.find({ user: user._id, createdAt: { $gte: earliestStart } })
            .select('exercise reps createdAt')
            .lean<Array<{ exercise: SupportedExercise; reps: number; createdAt: Date }>>();
        }

        return CHALLENGES.map((definition) => {
          const userChallenge = startedChallenges.find((c) => c.challengeId === definition.id);

          if (!userChallenge) {
            return {
              ...definition,
              startedAt: null,
              completedAt: null,
              completed: false,
              progress: definition.exercises.map(({ exercise, reps }) => ({
                exercise,
                reps: 0,
                required: reps,
                completed: false,
              })),
            };
          }

          const startTime = new Date(userChallenge.startedAt).getTime();
          const repsByExercise: Partial<Record<SupportedExercise, number>> = {};
          for (const workout of workouts) {
            if (new Date(workout.createdAt).getTime() < startTime) continue;
            repsByExercise[workout.exercise] =
              (repsByExercise[workout.exercise] || 0) + workout.reps;
          }

          return {
            ...definition,
            startedAt: userChallenge.startedAt,
            completedAt: userChallenge.completedAt ?? null,
            completed:
              Boolean(userChallenge.completedAt) || isChallengeComplete(definition, repsByExercise),
            progress: definition.exercises.map(({ exercise, reps }) => ({
              exercise,
              reps: repsByExercise[exercise] || 0,
              required: reps,
              completed: (repsByExercise[exercise] || 0) >= reps,
            })),
          };
        });
      } catch (error) {
        rethrowKnownError(error, 'Unable to load challenges', 'Failed to load challenges');
      }
    },
  },

  Mutation: {
    sendOtp: async (_parent: unknown, args: { email: string }, ctx: GraphQLContext) => {
      const email = normalizeEmail(args.email);
      if (!email) {
        throw badInputError('A valid email address is required');
      }

      const [ipLimited, emailLimited] = await Promise.all([
        isRateLimited(`otp:ip:${ctx.clientIp}`, {
          limit: 5,
          windowSeconds: 600,
          failClosed: true,
        }),
        isRateLimited(`otp:email:${email}`, {
          limit: 3,
          windowSeconds: 600,
          failClosed: true,
        }),
      ]);

      if (ipLimited || emailLimited) {
        throw rateLimitedError('Too many OTP requests. Please try again later.');
      }

      let otp: string;
      try {
        await connectDB();
        otp = await issueOtp(email);
      } catch (error) {
        logError('Failed to issue OTP', error);
        throw internalServerError('Unable to send OTP right now');
      }

      const emailConfig = getEmailConfig();
      if (!emailConfig) {
        if (!isProduction()) {
          logInfo('OTP generated (email not configured, dev fallback)', { email, otp });
          return {
            message: 'Email is not configured. Use the development OTP shown below.',
            devOtp: otp,
          };
        }
        logError('Email configuration is incomplete');
        throw serviceUnavailableError('Email service is temporarily unavailable');
      }

      try {
        const transporter = createTransporter(emailConfig);
        await transporter.sendMail({
          from: emailConfig.user,
          to: email,
          subject: 'Your FitVibe verification code',
          text: `Your FitVibe verification code is ${otp}. It expires in 5 minutes.`,
        });

        return {
          message: 'If the address is valid, an OTP has been sent.',
          devOtp: null,
        };
      } catch (error) {
        logError('Failed to send OTP email', error);
        if (!isProduction()) {
          logInfo('Falling back to development OTP', { email, otp });
          return {
            message: 'Email delivery failed. Use the development OTP shown below.',
            devOtp: otp,
          };
        }
        throw internalServerError('Unable to send OTP right now');
      }
    },

    verifyOtp: async (
      _parent: unknown,
      args: { email: string; otp: string },
      ctx: GraphQLContext
    ) => {
      try {
        const email = normalizeEmail(args.email);
        const otp = validateOtp(args.otp);

        if (!email || !otp) {
          throw badInputError('Invalid OTP or email');
        }

        const limited = await isRateLimited(`otp-verify:${ctx.clientIp}`, {
          limit: 10,
          windowSeconds: 300,
          failClosed: true,
        });
        if (limited) {
          throw rateLimitedError('Too many attempts. Please try again later.');
        }

        await connectDB();
        const result = await verifyAndConsumeOtp(email, otp);
        if (result !== 'valid') {
          throw badInputError('Invalid or expired OTP');
        }

        return {
          valid: true,
          message: 'OTP verified successfully',
        };
      } catch (error) {
        rethrowKnownError(error, 'Unable to verify OTP', 'Error verifying OTP');
      }
    },

    register: async (
      _parent: unknown,
      args: { input: { name: string; email: string; password: string; otp: string } },
      ctx: GraphQLContext
    ) => {
      try {
        const { input } = args;
        const name = validateName(input?.name);
        const email = normalizeEmail(input?.email);
        const otp = validateOtp(input?.otp);
        const passwordErrors = validatePassword(input?.password);

        if (!name || !email || !otp || passwordErrors.length > 0) {
          throw badInputError('Invalid registration details', passwordErrors);
        }

        const limited = await isRateLimited(`register:${ctx.clientIp}`, {
          limit: 10,
          windowSeconds: 3600,
          failClosed: true,
        });
        if (limited) {
          throw rateLimitedError('Too many attempts. Try again later.');
        }

        await connectDB();

        const existingUser = await User.findOne({ email }).lean();
        if (existingUser) {
          throw conflictError('User already exists');
        }

        const otpResult = await verifyAndConsumeOtp(email, otp);
        if (otpResult !== 'valid') {
          throw createGraphQLError('Invalid or expired OTP', 'UNAUTHENTICATED', 401);
        }

        const hashedPassword = await bcrypt.hash(input.password, 10);

        try {
          await User.create({
            name,
            email,
            password: hashedPassword,
            provider: 'credentials',
          });
        } catch (error) {
          if (isRecord(error) && error.code === 11000) {
            throw conflictError('User already exists');
          }
          logError('Failed to create user', error);
          throw internalServerError('Unable to create account');
        }

        return { message: 'User registered successfully' };
      } catch (error) {
        rethrowKnownError(error, 'Unable to complete registration', 'Registration failed');
      }
    },

    recordWorkout: async (
      _parent: unknown,
      args: { input: { clientWorkoutId: string; exercise: string; reps: number; activeSeconds?: number | null } },
      ctx: GraphQLContext
    ) => {
      try {
        const user = await ctx.requireUser();

        const limited = await isRateLimited(`workout:${user._id}:${ctx.clientIp}`, {
          limit: 60,
          windowSeconds: 60,
          failClosed: false,
        });
        if (limited) {
          throw rateLimitedError('Too many workout submissions. Please slow down.');
        }

        const { clientWorkoutId, exercise } = args.input;
        const reps = parsePositiveInteger(args.input.reps, MAX_REPS_PER_SUBMISSION);
        const activeSeconds = parsePositiveInteger(
          args.input.activeSeconds ?? undefined,
          MAX_ACTIVE_SECONDS_PER_SUBMISSION
        );

        if (
          typeof clientWorkoutId !== 'string' ||
          clientWorkoutId.length < 8 ||
          clientWorkoutId.length > 100
        ) {
          throw badInputError('A valid clientWorkoutId is required');
        }

        if (!SUPPORTED_EXERCISES.includes(exercise as SupportedExercise)) {
          throw badInputError('Unsupported exercise');
        }

        if (reps === null) {
          throw badInputError(`reps must be an integer between 1 and ${MAX_REPS_PER_SUBMISSION}`);
        }

        await connectDB();

        const startOfDay = new Date();
        startOfDay.setUTCHours(0, 0, 0, 0);
        const [todaysTotals] = await Workout.aggregate<{ total: number }>([
          { $match: { user: user._id, createdAt: { $gte: startOfDay } } },
          { $group: { _id: null, total: { $sum: '$reps' } } },
        ]);

        if ((todaysTotals?.total || 0) + reps > MAX_DAILY_REPS) {
          throw rateLimitedError('Daily workout limit reached');
        }

        const met = getMetForExercise(exercise as SupportedExercise);
        const reward = calculateWorkoutReward(reps, {
          met,
          weightKg: user.weightKg ?? null,
          activeSeconds,
        });

        try {
          await Workout.create({
            user: user._id,
            clientWorkoutId,
            exercise,
            reps,
            ...(activeSeconds !== null ? { activeSeconds } : {}),
            ...(reward.estimatedActiveCalories !== null
              ? { calories: reward.estimatedActiveCalories }
              : {}),
            points: reward.points,
            tokens: reward.tokens,
          });
        } catch (error) {
          if (isRecord(error) && error.code === 11000) {
            return {
              message: 'Workout already recorded',
              alreadyProcessed: true,
              reward: null,
              totals: null,
            };
          }
          throw error;
        }

        const updatedUser = await User.findByIdAndUpdate(
          user._id,
          {
            $inc: {
              calories: reward.estimatedActiveCalories ?? 0,
              points: reward.points,
              token: reward.tokens,
            },
          },
          { new: true }
        )
          .select('calories points token')
          .lean();

        await evaluateChallenges(user._id.toString());
        await invalidateCache('leaderboard:top:*');

        return {
          message: 'Workout recorded',
          alreadyProcessed: false,
          reward,
          totals: updatedUser
            ? {
                calories: updatedUser.calories ?? 0,
                points: updatedUser.points ?? 0,
                tokens: updatedUser.token ?? 0,
              }
            : null,
        };
      } catch (error) {
        rethrowKnownError(error, 'Unable to record workout', 'Error recording workout');
      }
    },

    startChallenge: async (
      _parent: unknown,
      args: { challengeId: string },
      ctx: GraphQLContext
    ) => {
      try {
        const user = await ctx.requireUser();
        const challengeId = typeof args.challengeId === 'string' ? args.challengeId : '';

        if (!challengeId || !getChallengeById(challengeId)) {
          throw badInputError('Unknown challenge');
        }

        await connectDB();

        const updated = await User.findOneAndUpdate(
          { _id: user._id, 'challenges.challengeId': { $ne: challengeId } },
          {
            $push: {
              challenges: { challengeId, startedAt: new Date(), progress: 0 },
            },
          },
          { new: true }
        )
          .select('challenges')
          .lean();

        if (!updated) {
          return { message: 'Challenge already started', alreadyStarted: true };
        }

        return { message: 'Challenge started', alreadyStarted: false };
      } catch (error) {
        rethrowKnownError(error, 'Unable to start challenge', 'Failed to start challenge');
      }
    },

    purchaseProduct: async (
      _parent: unknown,
      args: { productId: string },
      ctx: GraphQLContext
    ) => {
      try {
        const user = await ctx.requireUser();

        const limited = await isRateLimited(`purchase:${user._id}:${ctx.clientIp}`, {
          limit: 20,
          windowSeconds: 600,
          failClosed: true,
        });
        if (limited) {
          throw rateLimitedError('Too many purchase attempts. Please try again later.');
        }

        const productId = typeof args.productId === 'string' ? args.productId.trim() : '';
        if (!productId) {
          throw badInputError('A productId is required');
        }

        await connectDB();
        await ensureProductsSeeded();

        const product = Types.ObjectId.isValid(productId)
          ? await Product.findOne({ _id: productId, active: true })
          : await Product.findOne({ slug: productId.toLowerCase(), active: true });

        if (!product) {
          throw notFoundError('Product not found');
        }

        const updatedUser = await User.findOneAndUpdate(
          { _id: user._id, token: { $gte: product.price } },
          { $inc: { token: -product.price } },
          { new: true }
        )
          .select('token')
          .lean();

        if (!updatedUser) {
          throw conflictError('Insufficient tokens');
        }

        const purchase = await Purchase.create({
          user: user._id,
          product: product._id,
          productSlug: product.slug,
          tokens: product.price,
          status: 'completed',
        });

        return {
          message: 'Purchase completed',
          purchaseId: purchase._id.toString(),
          remainingTokens: updatedUser.token ?? 0,
          product: {
            slug: product.slug,
            name: product.name,
            price: product.price,
          },
        };
      } catch (error) {
        rethrowKnownError(error, 'Unable to complete purchase', 'Purchase failed');
      }
    },

    sendPurchaseEmail: async (
      _parent: unknown,
      args: { purchaseId: string },
      ctx: GraphQLContext
    ) => {
      try {
        const user = await ctx.requireUser();

        const limited = await isRateLimited(`purchase-email:${user._id}`, {
          limit: 5,
          windowSeconds: 600,
          failClosed: true,
        });
        if (limited) {
          throw rateLimitedError('Too many email requests. Please try again later.');
        }

        const purchaseId = typeof args.purchaseId === 'string' ? args.purchaseId.trim() : '';
        if (!purchaseId || !Types.ObjectId.isValid(purchaseId)) {
          throw badInputError('A valid purchaseId is required');
        }

        await connectDB();

        const purchase = await Purchase.findOne({
          _id: purchaseId,
          user: user._id,
          status: 'completed',
        });
        if (!purchase) {
          throw notFoundError('Purchase not found');
        }

        if (purchase.emailSentAt) {
          return { message: 'Confirmation email already sent' };
        }

        const emailConfig = getEmailConfig();
        if (!emailConfig) {
          logError('Email configuration is incomplete');
          throw serviceUnavailableError('Email service is temporarily unavailable');
        }

        const product = await Product.findById(purchase.product).select('name').lean();
        const productName = product?.name || 'your reward';

        const transporter = createTransporter(emailConfig);
        await transporter.sendMail({
          from: emailConfig.user,
          to: user.email,
          subject: 'Purchase Successful!',
          text: `Hi ${user.name || 'there'},

Your purchase of ${productName} was successful. ${purchase.tokens} tokens were deducted from your balance.

You will receive your reward within 3 working days. Keep flexing and burning calories.

Team FitVibe`,
        });

        purchase.emailSentAt = new Date();
        await purchase.save();

        return { message: 'Confirmation email sent' };
      } catch (error) {
        rethrowKnownError(
          error,
          'Unable to send confirmation email',
          'Failed to send purchase confirmation'
        );
      }
    },

    updateProfile: async (
      _parent: unknown,
      args: { input: { name?: string | null; currentPassword?: string | null; newPassword?: string | null; weightKg?: number | null } },
      ctx: GraphQLContext
    ) => {
      try {
        const sessionUser = await ctx.requireUser();

        const limited = await isRateLimited(`profile-update:${sessionUser._id}`, {
          limit: 10,
          windowSeconds: 600,
          failClosed: true,
        });
        if (limited) {
          throw rateLimitedError('Too many profile updates. Please try again later.');
        }

        const { input } = args;
        const hasName = input.name !== undefined && input.name !== null;
        const hasNewPassword =
          typeof input.newPassword === 'string' && input.newPassword.length > 0;
        const hasWeightKg = input.weightKg !== undefined && input.weightKg !== null;

        if (!hasName && !hasNewPassword && !hasWeightKg) {
          throw badInputError('Nothing to update');
        }

        await connectDB();
        const user = await User.findById(sessionUser._id).select('+password');
        if (!user) {
          throw notFoundError('User not found');
        }

        if (hasName) {
          const name = validateName(input.name);
          if (!name) {
            throw badInputError('Name must be between 2 and 80 characters');
          }
          user.name = name;
        }

        if (hasNewPassword) {
          const passwordErrors = validatePassword(input.newPassword);
          if (passwordErrors.length > 0) {
            throw badInputError(passwordErrors.join('. '), passwordErrors);
          }

          if (user.password) {
            const currentPassword =
              typeof input.currentPassword === 'string' ? input.currentPassword : '';
            const isValid = await bcrypt.compare(currentPassword, user.password);
            if (!isValid) {
              throw forbiddenError('Incorrect current password');
            }
          }

          user.password = await bcrypt.hash(input.newPassword as string, 10);
          if (!user.provider) user.provider = 'credentials';
        }

        if (hasWeightKg) {
          const weightKg = validateWeightKg(input.weightKg);
          if (weightKg === null) {
            throw badInputError('Weight must be between 20 and 400 kg');
          }
          user.weightKg = weightKg;
        }

        await user.save();

        return { message: 'User updated successfully' };
      } catch (error) {
        rethrowKnownError(error, 'Unable to update profile', 'Error while updating user');
      }
    },

    addPose: async (
      _parent: unknown,
      args: { input: { name?: string | null; keypoints: PoseKeypointInput[] } },
      ctx: GraphQLContext
    ) => {
      try {
        const user = await ctx.requireUser();
        const rawInput = args.input;

        const keypoints = validatePoseKeypoints(rawInput?.keypoints);
        if (!keypoints) {
          throw badInputError('Invalid pose data: 17 reliable keypoints are required');
        }

        const rawName = rawInput?.name;
        const name =
          typeof rawName === 'string' && rawName.trim().length > 0
            ? rawName.trim().slice(0, 80)
            : undefined;

        if ((user.customPoses?.length || 0) >= MAX_CUSTOM_POSES) {
          throw conflictError('Custom pose limit reached');
        }

        await connectDB();

        const poseId = new Types.ObjectId();
        const createdAt = new Date();
        const poseDoc = { _id: poseId, name, keypoints, createdAt };

        await User.findByIdAndUpdate(user._id, { $push: { customPoses: poseDoc } });

        return {
          message: 'Pose saved successfully',
          pose: {
            id: poseId.toString(),
            name: name ?? null,
            keypoints,
            createdAt,
          },
        };
      } catch (error) {
        rethrowKnownError(error, 'Unable to save pose', 'Error saving pose');
      }
    },
  },
};

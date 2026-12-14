import { createSchema } from 'graphql-yoga';
import { resolvers } from '@/lib/graphql/resolvers';
import type { GraphQLContext } from '@/lib/graphql/context';

export const typeDefs = /* GraphQL */ `
  scalar DateTime

  type HealthStatus {
    status: String!
    timestamp: DateTime!
  }

  type UserSummary {
    id: ID!
    name: String
    email: String!
    points: Int!
    calories: Int!
    tokens: Int!
    weightKg: Float
    rank: Int!
    totalUsers: Int!
    percentile: Float!
  }

  type LeaderboardUser {
    id: ID!
    name: String!
    points: Int!
    createdAt: DateTime
    image: String
  }

  type Product {
    id: ID!
    slug: String!
    name: String!
    description: String!
    price: Int!
    image: String
    features: [String!]!
  }

  type PoseKeypoint {
    x: Float!
    y: Float!
    z: Float
    score: Float
    name: String
  }

  input PoseKeypointInput {
    x: Float!
    y: Float!
    z: Float
    score: Float
    name: String
  }

  type Pose {
    id: ID!
    name: String
    keypoints: [PoseKeypoint!]!
    createdAt: DateTime!
  }

  type ChallengeExerciseProgress {
    exercise: String!
    reps: Int!
    required: Int!
    completed: Boolean!
  }

  type Challenge {
    id: ID!
    title: String!
    description: String!
    difficulty: String!
    timeLimit: String!
    reward: Int!
    startedAt: DateTime
    completedAt: DateTime
    completed: Boolean!
    progress: [ChallengeExerciseProgress!]!
  }

  type WorkoutReward {
    estimatedActiveCalories: Float
    points: Int!
    tokens: Int!
  }

  type WorkoutTotals {
    calories: Int!
    points: Int!
    tokens: Int!
  }

  type RecordWorkoutPayload {
    message: String!
    alreadyProcessed: Boolean!
    reward: WorkoutReward
    totals: WorkoutTotals
  }

  type StartChallengePayload {
    message: String!
    alreadyStarted: Boolean!
  }

  type PurchasedProductSummary {
    slug: String!
    name: String!
    price: Int!
  }

  type PurchasePayload {
    message: String!
    purchaseId: ID!
    remainingTokens: Int!
    product: PurchasedProductSummary!
  }

  type AddPosePayload {
    message: String!
    pose: Pose!
  }

  type SendOtpPayload {
    message: String!
    devOtp: String
  }

  type VerifyOtpPayload {
    valid: Boolean!
    message: String!
  }

  type MessagePayload {
    message: String!
  }

  input RegisterInput {
    name: String!
    email: String!
    password: String!
    otp: String!
  }

  input RecordWorkoutInput {
    clientWorkoutId: String!
    exercise: String!
    reps: Int!
    activeSeconds: Int
  }

  input UpdateProfileInput {
    name: String
    currentPassword: String
    newPassword: String
    weightKg: Float
  }

  input AddPoseInput {
    name: String
    keypoints: [PoseKeypointInput!]!
  }

  type Query {
    health: HealthStatus!
    me: UserSummary!
    leaderboard(limit: Int = 5): [LeaderboardUser!]!
    products: [Product!]!
    myPoses: [Pose!]!
    challenges: [Challenge!]!
  }

  type Mutation {
    sendOtp(email: String!): SendOtpPayload!
    verifyOtp(email: String!, otp: String!): VerifyOtpPayload!
    register(input: RegisterInput!): MessagePayload!
    recordWorkout(input: RecordWorkoutInput!): RecordWorkoutPayload!
    startChallenge(challengeId: String!): StartChallengePayload!
    purchaseProduct(productId: String!): PurchasePayload!
    sendPurchaseEmail(purchaseId: ID!): MessagePayload!
    updateProfile(input: UpdateProfileInput!): MessagePayload!
    addPose(input: AddPoseInput!): AddPosePayload!
  }
`;

export const schema = createSchema<GraphQLContext>({
  typeDefs,
  resolvers,
});

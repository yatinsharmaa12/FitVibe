"use client"

import { useEffect, useState } from "react"
import { useForm } from "react-hook-form"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { useSession } from "next-auth/react"
import { toast } from "@/hooks/use-toast"
import { graphqlRequest } from "@/lib/graphql-client"

type FormValues = {
  name: string
  email: string
  weightKg: string
  currentPassword: string
  newPassword: string
}

export default function UpdateProfileForm() {
  const { data: session } = useSession();
  const [isLoading, setIsLoading] = useState(false)

  const form = useForm<FormValues>({
    defaultValues: {
      name: "",
      email: "user@example.com",
      weightKg: "",
      currentPassword: "",
      newPassword: "",
    },
  })


  useEffect(() => {
    if (session?.user?.email) {
      form.setValue("email", session.user.email);
    }
  }, [session, form]);

  async function onSubmit(values: FormValues) {
    setIsLoading(true)
    try {
      const weightValue = values.weightKg.trim();
      const weightKg = weightValue === "" ? undefined : Number(weightValue);
      await graphqlRequest<{ updateProfile: { message: string } }>(
        `mutation UpdateProfile($input: UpdateProfileInput!) {
          updateProfile(input: $input) {
            message
          }
        }`,
        {
          input: {
            name: values.name,
            currentPassword: values.currentPassword,
            newPassword: values.newPassword,
            ...(weightKg !== undefined ? { weightKg } : {}),
          },
        }
      );
      toast({ title: "User Updated Successfully", variant: "success" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to update profile";
      toast({ title: message, variant: "destructive" });
      console.error('Error updating profile:', error);
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <Card className="w-full max-w-2xl rounded-3xl border-2 border-white/10 bg-zinc-900/50 text-white shadow-2xl shadow-black/50 backdrop-blur-xl">
      <CardHeader>
        <CardTitle className="text-2xl font-bold text-white">Update Profile</CardTitle>
        <CardDescription className="text-zinc-400">Change your profile information here.</CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              rules={{
                required: "Name is required",
                minLength: { value: 2, message: "Name must be at least 2 characters" },
              }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input {...field} className="border-white/10 bg-zinc-950 text-white" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />


            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email</FormLabel>
                  <FormControl>
                    <Input {...field} disabled className="border-white/10 bg-zinc-950 text-zinc-400" />
                  </FormControl>
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="weightKg"
              rules={{
                validate: (value) => {
                  if (!value) return true;
                  const parsed = Number(value);
                  return (
                    (Number.isFinite(parsed) && parsed >= 20 && parsed <= 400) ||
                    "Weight must be between 20 and 400 kg"
                  );
                },
              }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Weight (kg)</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.1"
                      placeholder="e.g. 70"
                      {...field}
                      className="border-white/10 bg-zinc-950 text-white"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="currentPassword"
              rules={{
                required: "Current password is required",
                minLength: { value: 8, message: "Password must be at least 8 characters" },
              }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Current Password</FormLabel>
                  <FormControl>
                    <Input type="password" {...field} className="border-white/10 bg-zinc-950 text-white" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="newPassword"
              rules={{
                minLength: { value: 8, message: "Password must be at least 8 characters" },
              }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>New Password</FormLabel>
                  <FormControl>
                    <Input type="password" {...field} className="border-white/10 bg-zinc-950 text-white" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" className="w-full rounded-2xl bg-yellow-400 py-6 font-black text-black hover:bg-yellow-300" disabled={isLoading}>
              {isLoading ? "Updating..." : "Update Profile"}
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  )
}

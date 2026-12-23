"use client";

import { OTP_LENGTH } from "@aliturki/stackberth-common/constants";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { FormField } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { authClient, signIn } from "@/lib/auth-client";
import { useZodForm } from "@/lib/forms/use-zod-form";

const emailSchema = z.object({ email: z.email("invalid email") });
const otpSchema = z.object({
  otp: z
    .string()
    .trim()
    .regex(
      new RegExp(`^\\d{${OTP_LENGTH}}$`),
      `enter the ${OTP_LENGTH}-digit code`,
    ),
});

type EmailValues = z.infer<typeof emailSchema>;
type OtpValues = z.infer<typeof otpSchema>;

type AuthFormProps = { redirectTo: string; hasGoogle: boolean };

export function AuthForm({ redirectTo, hasGoogle }: AuthFormProps) {
  const [sentTo, setSentTo] = useState<string | null>(null);

  const emailForm = useZodForm(emailSchema, { defaultValues: { email: "" } });
  const otpForm = useZodForm(otpSchema, { defaultValues: { otp: "" } });

  async function onSendCode(values: EmailValues) {
    const { error } = await authClient.emailOtp.sendVerificationOtp({
      email: values.email,
      type: "sign-in",
    });
    if (error) {
      toast.error(error.message ?? "couldn't send the code");
      return;
    }
    setSentTo(values.email);
  }

  async function onVerify(values: OtpValues) {
    if (!sentTo) return;
    const { error } = await signIn.emailOtp({ email: sentTo, otp: values.otp });
    if (error) {
      toast.error(error.message ?? "invalid or expired code");
      return;
    }
    window.location.assign(redirectTo);
  }

  async function onResend() {
    if (!sentTo) return;
    const { error } = await authClient.emailOtp.sendVerificationOtp({
      email: sentTo,
      type: "sign-in",
    });
    if (error) toast.error(error.message ?? "couldn't resend");
    else toast.success("new code sent");
  }

  if (sentTo) {
    return (
      <form
        onSubmit={otpForm.handleSubmit(onVerify)}
        className="flex flex-col gap-4"
      >
        <p className="text-muted-foreground text-[12px]">
          Enter the {OTP_LENGTH}-digit code sent to{" "}
          <span className="text-foreground font-medium">{sentTo}</span>.
        </p>
        <FormField
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          label="Verification code"
          required
          autoFocus
          placeholder="12345678"
          error={otpForm.formState.errors.otp}
          {...otpForm.register("otp")}
        />
        <Button type="submit" disabled={otpForm.formState.isSubmitting}>
          {otpForm.formState.isSubmitting ? "Verifying..." : "Verify & sign in"}
        </Button>
        <div className="flex items-center justify-between">
          <Button
            type="button"
            variant="link"
            className="px-0"
            onClick={onResend}
          >
            Resend code
          </Button>
          <Button
            type="button"
            variant="link"
            className="px-0"
            onClick={() => {
              setSentTo(null);
              otpForm.reset({ otp: "" });
            }}
          >
            Use a different email
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {hasGoogle && <GoogleSignIn redirectTo={redirectTo} />}
      <form
        onSubmit={emailForm.handleSubmit(onSendCode)}
        className="flex flex-col gap-4"
      >
        <FormField
          type="email"
          label="Email"
          required
          autoComplete="email"
          placeholder="you@example.com"
          error={emailForm.formState.errors.email}
          {...emailForm.register("email")}
        />
        <Button type="submit" disabled={emailForm.formState.isSubmitting}>
          {emailForm.formState.isSubmitting ? "Continuing..." : "Continue"}
        </Button>
      </form>
    </div>
  );
}

function GoogleSignIn({ redirectTo }: { redirectTo: string }) {
  const [googleLoading, setGoogleLoading] = useState(false);

  async function onGoogle() {
    setGoogleLoading(true);
    const { error } = await signIn.social({
      provider: "google",
      callbackURL: redirectTo,
    });
    if (error) {
      toast.error(error.message ?? "Google sign-in failed");
      setGoogleLoading(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={googleLoading}
        onClick={onGoogle}
      >
        <GoogleGlyph />
        {googleLoading ? "Redirecting..." : "Continue with Google"}
      </Button>

      <div className="flex items-center gap-3">
        <span className="bg-border h-px flex-1" />
        <span className="text-muted-foreground text-[11px] uppercase tracking-wide">
          or
        </span>
        <span className="bg-border h-px flex-1" />
      </div>
    </>
  );
}

function GoogleGlyph() {
  return (
    <svg
      className="mr-1 h-4 w-4"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#4285F4"
        d="M23.06 12.25c0-.85-.07-1.47-.22-2.12H12.24v3.85h6.19c-.12 1-.8 2.5-2.3 3.51l-.02.14 3.34 2.59.23.02c2.13-1.96 3.36-4.85 3.36-8z"
      />
      <path
        fill="#34A853"
        d="M12.24 24c3.04 0 5.59-1 7.45-2.72l-3.55-2.75c-.95.66-2.22 1.12-3.9 1.12-2.98 0-5.5-1.96-6.4-4.67l-.13.01-3.48 2.69-.05.13C4.03 21.3 7.85 24 12.24 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.98c-.24-.7-.37-1.45-.37-2.23 0-.78.13-1.53.36-2.23l-.01-.15-3.52-2.73-.11.05A11.99 11.99 0 0 0 .48 12.75c0 1.94.47 3.77 1.28 5.4l4.08-3.17z"
      />
      <path
        fill="#EB4335"
        d="M12.24 4.75c2.11 0 3.54.91 4.35 1.67l3.18-3.1C17.82 1.19 15.28 0 12.24 0 7.85 0 4.03 2.7 2.24 6.62l4.07 3.16c.91-2.71 3.43-5.03 5.93-5.03z"
      />
    </svg>
  );
}

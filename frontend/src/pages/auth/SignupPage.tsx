import { Loader2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { useAuthConfig, useSignup } from "@/lib/queries";
import { AuthLayout } from "./AuthLayout";
import { FormField } from "./FormField";
import { validateEmail, validateNewPassword } from "./validation";

export function SignupPage() {
  const [form, setForm] = useState({ display_name: "", email: "", password: "", confirm: "" });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [formError, setFormError] = useState<string>();
  const signup = useSignup();
  const navigate = useNavigate();
  const { data: config } = useAuthConfig();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const next = {
      display_name: form.display_name.trim() ? undefined : "Name is required.",
      email: validateEmail(form.email),
      password: validateNewPassword(form.password),
      confirm: form.confirm === form.password ? undefined : "Passwords do not match.",
    };
    setErrors(next);
    setFormError(undefined);
    if (Object.values(next).some(Boolean)) return;
    signup.mutate(
      { display_name: form.display_name.trim(), email: form.email.trim(), password: form.password },
      {
        onSuccess: () => navigate("/app", { replace: true }),
        onError: (err) => {
          if (err instanceof ApiError && err.code === "validation_error") setErrors(err.fieldErrors());
          else if (err instanceof ApiError && err.code === "email_taken") setErrors({ email: err.message });
          else setFormError(err.message);
        },
      },
    );
  };

  if (config?.signup === false) {
    return (
      <AuthLayout title="Sign-up is closed" subtitle="This JudgeTrust server only allows accounts made by its admin.">
        <p className="text-sm text-fg-muted">
          Ask the admin to create an account for you. Already have one?{" "}
          <Link to="/login" className="font-medium text-accent-text hover:underline">
            Log in
          </Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Create your account" subtitle="Set up a local workspace to start evaluating models.">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormField id="display_name" label="Name" autoComplete="name" value={form.display_name} onChange={set("display_name")} error={errors.display_name} />
        <FormField id="email" label="Email" type="email" autoComplete="email" value={form.email} onChange={set("email")} error={errors.email} />
        <FormField id="password" label="Password" type="password" autoComplete="new-password" value={form.password} onChange={set("password")} error={errors.password} />
        <FormField id="confirm" label="Confirm password" type="password" autoComplete="new-password" value={form.confirm} onChange={set("confirm")} error={errors.confirm} />
        <p className="text-xs text-fg-muted">At least 8 characters, with a letter and a number.</p>
        {formError && (
          <p role="alert" className="rounded-md bg-error/10 px-3 py-2 text-sm text-error">
            {formError}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={signup.isPending}>
          {signup.isPending && <Loader2 className="animate-spin" />} Create account
        </Button>
      </form>
      <p className="mt-6 text-sm text-fg-muted">
        Already have an account?{" "}
        <Link to="/login" className="font-medium text-accent-text hover:underline">
          Log in
        </Link>
      </p>
    </AuthLayout>
  );
}

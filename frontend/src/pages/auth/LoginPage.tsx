import { Loader2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { useAuthConfig, useLogin } from "@/lib/queries";
import { AuthLayout } from "./AuthLayout";
import { FormField } from "./FormField";
import { validateEmail } from "./validation";

export function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [formError, setFormError] = useState<string>();
  const login = useLogin();
  const { data: config } = useAuthConfig();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const next = { email: validateEmail(email), password: password ? undefined : "Password is required." };
    setErrors(next);
    setFormError(undefined);
    if (next.email || next.password) return;
    login.mutate(
      { email: email.trim(), password },
      {
        onSuccess: () => {
          const target = params.get("next");
          navigate(target?.startsWith("/app") ? target : "/app", { replace: true });
        },
        onError: (err) => {
          if (err instanceof ApiError && err.code === "validation_error") setErrors(err.fieldErrors());
          else setFormError(err.message);
        },
      },
    );
  };

  return (
    <AuthLayout title="Log in" subtitle="Welcome back to your JudgeTrust workspace.">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormField id="email" label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} />
        <FormField id="password" label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} />
        {formError && (
          <p role="alert" className="rounded-md bg-error/10 px-3 py-2 text-sm text-error">
            {formError}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={login.isPending}>
          {login.isPending && <Loader2 className="animate-spin" />} Log in
        </Button>
      </form>
      {config?.signup === false ? (
        <p className="mt-6 text-sm text-fg-muted">No account yet? Ask the admin of this server to create one for you.</p>
      ) : (
        <p className="mt-6 text-sm text-fg-muted">
          No account yet?{" "}
          <Link to="/signup" className="font-medium text-accent-text hover:underline">
            Create one
          </Link>
        </p>
      )}
      <p className="mt-2 text-xs text-fg-muted">
        Forgot your password? Reset it on this machine with{" "}
        <code className="font-mono">python -m app.cli reset-password you@example.com</code> in the backend folder.
      </p>
    </AuthLayout>
  );
}

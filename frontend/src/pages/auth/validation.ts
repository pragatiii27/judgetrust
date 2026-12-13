/** Client-side checks mirror the backend rules so users get instant feedback.
 *  The backend still validates everything. */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(v: string): string | undefined {
  if (!v.trim()) return "Email is required.";
  if (!EMAIL.test(v.trim())) return "Enter a valid email address.";
}

export function validateNewPassword(v: string): string | undefined {
  if (v.length < 8) return "Use at least 8 characters.";
  if (v.trim() !== v) return "Password cannot start or end with spaces.";
  if (!/[a-zA-Z]/.test(v) || !/\d/.test(v)) return "Include at least one letter and one number.";
}

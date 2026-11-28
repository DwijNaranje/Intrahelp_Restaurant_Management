export const OWNER_ALREADY_REGISTERED_MESSAGE =
  'An owner account is already registered for this restaurant. Please sign in using your existing credentials.';

export interface PasswordStrengthChecks {
  minLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
}

export function evaluatePasswordStrength(password: string): {
  checks: PasswordStrengthChecks;
  score: number;
  isStrong: boolean;
  firstError: string | null;
} {
  const checks: PasswordStrengthChecks = {
    minLength: password.length >= 8,
    hasUppercase: /[A-Z]/.test(password),
    hasLowercase: /[a-z]/.test(password),
    hasNumber: /\d/.test(password),
    hasSpecial: /[^A-Za-z0-9]/.test(password),
  };

  const score = Object.values(checks).filter(Boolean).length;
  let firstError: string | null = null;

  if (!checks.minLength) {
    firstError = 'Password must be at least 8 characters long.';
  } else if (password.length > 128) {
    firstError = 'Password must be 128 characters or fewer.';
  } else if (!checks.hasUppercase) {
    firstError = 'Password must include at least one uppercase letter.';
  } else if (!checks.hasLowercase) {
    firstError = 'Password must include at least one lowercase letter.';
  } else if (!checks.hasNumber) {
    firstError = 'Password must include at least one number.';
  } else if (!checks.hasSpecial) {
    firstError = 'Password must include at least one special character (e.g. !@#$%).';
  }

  return {
    checks,
    score,
    isStrong: firstError === null,
    firstError,
  };
}

export function normalizeOwnerId(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateOwnerIdFormat(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = normalizeOwnerId(raw);
  if (!normalized) {
    return { valid: false, normalized, error: 'Owner ID is required.' };
  }
  if (!/^[a-z0-9._-]{3,32}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error:
        'Owner ID must be 3–32 characters using only letters, numbers, dots (.), underscores (_), or hyphens (-).',
    };
  }
  return { valid: true, normalized };
}

export function validateOwnerEmail(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = raw.trim().toLowerCase();
  if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized) || normalized.length > 254) {
    return { valid: false, normalized, error: 'Please enter a valid email address.' };
  }
  return { valid: true, normalized };
}

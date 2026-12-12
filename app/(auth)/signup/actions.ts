"use server";
// public: sign-up is an unauthenticated entry point (SEC-30 exception). Every control lives in signUpCore.

import { signUpCore, type SignUpState } from "@/lib/auth/signup";

export type { SignUpState };

export async function signUp(_prev: SignUpState, formData: FormData): Promise<SignUpState> {
  return signUpCore(Object.fromEntries(formData));
}

"use client";
import { useActionState } from "react";
import { login, signup, type AuthState } from "./actions";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(mode === "signup" ? signup : login, {});
  return (
    <form action={action} className="card flex flex-col gap-3 p-5">
      <h2 className="text-lg font-bold">{mode === "signup" ? "Create your account" : "Sign in"}</h2>
      {mode === "signup" && (
        <div>
          <label className="label" htmlFor="name">Name</label>
          <input className="input" id="name" name="name" autoComplete="name" />
        </div>
      )}
      <div>
        <label className="label" htmlFor="email">Email</label>
        <input className="input" id="email" name="email" type="email" autoComplete="email" required />
      </div>
      <div>
        <label className="label" htmlFor="password">Password</label>
        <input
          className="input"
          id="password"
          name="password"
          type="password"
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          minLength={mode === "signup" ? 8 : undefined}
          required
        />
      </div>
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      <button className="btn btn-primary mt-1" disabled={pending}>
        {pending ? "One sec…" : mode === "signup" ? "Create account" : "Sign in"}
      </button>
      {mode === "signup" && <p className="muted text-xs">This is a single-owner app: sign-up closes after this account is created.</p>}
    </form>
  );
}

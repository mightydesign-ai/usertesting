import { SignJWT, jwtVerify } from "jose";

/**
 * Upload tokens let a browser write to exactly one session, and nothing else.
 * They are handed out when a session starts and checked on every chunk, answer and task result.
 */
export type UploadClaims = { sid: string; org: string; study: string | null };

export async function signUploadToken(claims: UploadClaims, secret: Uint8Array): Promise<string> {
  return new SignJWT({ org: claims.org, study: claims.study })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.sid)
    .setAudience("upload")
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(secret);
}

export async function verifyUploadToken(token: string, secret: Uint8Array): Promise<UploadClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secret, { audience: "upload", algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || typeof payload.org !== "string") return null;
    return { sid: payload.sub, org: payload.org, study: typeof payload.study === "string" ? payload.study : null };
  } catch {
    return null;
  }
}

/** `ver` is the user's session_version when the cookie was issued; a password reset bumps it. */
export type LoginClaims = { uid: string; org: string; ver: number };

export async function signLoginToken(claims: LoginClaims, secret: Uint8Array): Promise<string> {
  return new SignJWT({ org: claims.org, ver: claims.ver })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.uid)
    .setAudience("login")
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secret);
}

export async function verifyLoginToken(token: string, secret: Uint8Array): Promise<LoginClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secret, { audience: "login", algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || typeof payload.org !== "string") return null;
    return { uid: payload.sub, org: payload.org, ver: typeof payload.ver === "number" ? payload.ver : 0 };
  } catch {
    return null;
  }
}

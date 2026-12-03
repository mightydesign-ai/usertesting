import "server-only";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export const env = {
  get databaseUrl() {
    return required("DATABASE_URL");
  },
  get region() {
    return required("REGION");
  },
  /** Regions offered at signup, from REGIONS="ca=Canada,eu=European Union". */
  get regions(): { id: string; label: string }[] {
    const raw = process.env.REGIONS ?? `${required("REGION")}=${required("REGION")}`;
    return raw.split(",").map((pair) => {
      const [id, label] = pair.split("=");
      return { id: id.trim(), label: (label ?? id).trim() };
    });
  },
  get publicUrl() {
    // On Vercel, fall back to the project's production domain until a custom domain is set.
    const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    if (!process.env.PUBLIC_URL && vercel) return `https://${vercel}`;
    return required("PUBLIC_URL").replace(/\/$/, "");
  },
  get authSecret() {
    const secret = required("AUTH_SECRET");
    if (secret.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters");
    return new TextEncoder().encode(secret);
  },
};

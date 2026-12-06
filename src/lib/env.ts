import { z } from "zod";

/** Variables d'environnement validées. Les options absentes désactivent proprement la fonctionnalité. */
const schema = z.object({
  DATABASE_URL: z.string().min(1),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET doit contenir au moins 32 caractères"),
  APP_URL: z.string().default("http://localhost:3000"),
  ANTHROPIC_API_KEY: z.string().optional().default(""),
  AI_MODEL: z.string().optional().default("claude-opus-5-5"),
  SMTP_HOST: z.string().optional().default(""),
  SMTP_PORT: z.coerce.number().optional().default(587),
  SMTP_USER: z.string().optional().default(""),
  SMTP_PASSWORD: z.string().optional().default(""),
  SMTP_FROM: z.string().optional().default("Building Radar <no-reply@localhost>"),
  BDNB_API_KEY: z.string().optional().default(""),
  LISTINGS_PARTNER_API_URL: z.string().optional().default(""),
  LISTINGS_PARTNER_API_KEY: z.string().optional().default(""),
});

let cached: z.infer<typeof schema> | null = null;
export function env() {
  if (!cached) cached = schema.parse(process.env);
  return cached;
}

export const features = {
  ai: () => env().ANTHROPIC_API_KEY.length > 0,
  email: () => env().SMTP_HOST.length > 0,
  listingsPartner: () => env().LISTINGS_PARTNER_API_URL.length > 0 && env().LISTINGS_PARTNER_API_KEY.length > 0,
};

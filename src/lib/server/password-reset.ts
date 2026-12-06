import { createHash, randomBytes } from "node:crypto";

export const RESET_TTL_MINUTES = 60;
export const newResetToken = () => randomBytes(32).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

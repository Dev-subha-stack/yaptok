import { getNeonAuth } from "@/lib/auth/neon";

export const { GET, POST, PUT, PATCH, DELETE } = getNeonAuth().handler();

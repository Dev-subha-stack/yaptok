"use client";

let inMemoryIdToken: string | null = null;

export function setMemoryToken(token: string | null) {
  inMemoryIdToken = token;
}

export function getMemoryToken(): string | null {
  return inMemoryIdToken;
}

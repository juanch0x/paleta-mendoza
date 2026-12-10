import { describe, expect, it } from "vitest";

import { hashPassword, PBKDF2_ITERATIONS, verifyPassword } from "./password";

describe("password hashing", () => {
  it("stores a PBKDF2-SHA-256 hash with its iteration count and salt, not scrypt", async () => {
    const hash = await hashPassword("caballo azul");

    expect(hash).toMatch(
      new RegExp(
        `^pbkdf2-sha256\\$${PBKDF2_ITERATIONS}\\$[A-Za-z0-9+/=]+\\$[A-Za-z0-9+/=]+$`
      )
    );
  });

  it("verifies the right password and refuses a wrong one", async () => {
    const hash = await hashPassword("caballo azul");

    await expect(
      verifyPassword({ hash, password: "caballo azul" })
    ).resolves.toBe(true);
    await expect(
      verifyPassword({ hash, password: "caballo azuL" })
    ).resolves.toBe(false);
  });

  it("salts every hash, so the same password never gives the same hash", async () => {
    const [first, second] = await Promise.all([
      hashPassword("caballo azul"),
      hashPassword("caballo azul"),
    ]);

    expect(first).not.toBe(second);
  });

  it("keeps verifying a hash made with the previous 60,000 iterations", async () => {
    const previous = await hashPassword("caballo azul", { iterations: 60_000 });

    expect(PBKDF2_ITERATIONS).not.toBe(60_000);
    expect(previous.startsWith("pbkdf2-sha256$60000$")).toBe(true);
    await expect(
      verifyPassword({ hash: previous, password: "caballo azul" })
    ).resolves.toBe(true);
    await expect(
      verifyPassword({ hash: previous, password: "otra cosa" })
    ).resolves.toBe(false);
  });

  it("never hashes below the NIST floor of 10,000 iterations", () => {
    expect(PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(10_000);
  });

  it("keeps verifying a hash made with an older iteration count", async () => {
    const old = await hashPassword("caballo azul", { iterations: 1_000 });

    expect(old.startsWith("pbkdf2-sha256$1000$")).toBe(true);
    await expect(
      verifyPassword({ hash: old, password: "caballo azul" })
    ).resolves.toBe(true);
    await expect(
      verifyPassword({ hash: old, password: "otra cosa" })
    ).resolves.toBe(false);
  });

  it.each([
    ["an scrypt hash", "c2FsdA==:a2V5"],
    ["an unknown algorithm", "pbkdf2-sha1$1000$c2FsdA==$a2V5"],
    ["a zero iteration count", "pbkdf2-sha256$0$c2FsdA==$a2V5"],
    ["a non-numeric iteration count", "pbkdf2-sha256$mil$c2FsdA==$a2V5"],
    ["bad base64", "pbkdf2-sha256$1000$***$a2V5"],
    ["an empty string", ""],
  ])("refuses %s instead of throwing", async (_case, hash) => {
    await expect(
      verifyPassword({ hash, password: "caballo azul" })
    ).resolves.toBe(false);
  });
});

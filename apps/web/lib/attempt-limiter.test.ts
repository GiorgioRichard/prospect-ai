import { describe, expect, it } from "vitest";
import { allowAttempt, clientIp, createAttemptLimiter } from "./attempt-limiter";

describe("createAttemptLimiter", () => {
  it("bloqueia depois do máximo e libera quando a janela vira", () => {
    let t = 0;
    const limiter = createAttemptLimiter(() => t);
    const limit = { max: 2, windowMs: 1000 };
    expect(limiter.hit("a", limit).allowed).toBe(true);
    expect(limiter.hit("a", limit).allowed).toBe(true);
    expect(limiter.hit("a", limit)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(limiter.hit("b", limit).allowed).toBe(true);
    t = 1000;
    expect(limiter.hit("a", limit).allowed).toBe(true);
  });

  it("não cresce sem limite de chaves", () => {
    const limiter = createAttemptLimiter(() => 0, 3);
    for (let i = 0; i < 10; i += 1) limiter.hit(`k${i}`, { max: 1, windowMs: 1000 });
    // A chave mais antiga foi descartada: volta a ser permitida.
    expect(limiter.hit("k0", { max: 1, windowMs: 1000 }).allowed).toBe(true);
  });
});

describe("allowAttempt", () => {
  it("conta todas as chaves e bloqueia se qualquer uma estourar", () => {
    const limiter = createAttemptLimiter(() => 0);
    const one = { max: 1, windowMs: 1000 };
    const many = { max: 100, windowMs: 1000 };
    expect(allowAttempt([["email:x", one], ["ip:1", many]], limiter)).toBe(true);
    expect(allowAttempt([["email:x", one], ["ip:1", many]], limiter)).toBe(false);
    expect(allowAttempt([["email:y", one], ["ip:1", many]], limiter)).toBe(true);
  });
});

describe("clientIp", () => {
  it("usa o primeiro X-Forwarded-For, depois X-Real-IP", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.5, 10.0.0.1" }))).toBe("203.0.113.5");
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.7" }))).toBe("198.51.100.7");
    expect(clientIp(new Headers())).toBe("local");
  });
});

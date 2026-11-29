import { beforeEach, describe, expect, it } from "vitest";
import { changeLockPassword, disableLock, enableLock, isLockEnabled, isUnlocked, lockAwareStorage, lockNow, resumeFromTab, setIterationsForTests, unlock, wipeDevice } from "./lock";

const NAME = "overcal:connections";

beforeEach(() => {
  setIterationsForTests(1000);
  wipeDevice();
  sessionStorage.clear();
});

describe("local lock", () => {
  it("is transparent while off", async () => {
    await lockAwareStorage.setItem(NAME, '{"a":1}');
    expect(localStorage.getItem(NAME)).toBe('{"a":1}');
    expect(await lockAwareStorage.getItem(NAME)).toBe('{"a":1}');
  });

  it("encrypts what is stored, and what is written afterwards", async () => {
    localStorage.setItem(NAME, '{"url":"https://secret.example/cal.ics"}');
    await enableLock("correct horse", false);
    expect(isLockEnabled()).toBe(true);
    expect(localStorage.getItem(NAME)).toMatch(/^enc:v1:/);
    expect(localStorage.getItem(NAME)).not.toContain("secret.example");
    expect(await lockAwareStorage.getItem(NAME)).toBe('{"url":"https://secret.example/cal.ics"}');

    await lockAwareStorage.setItem(NAME, '{"b":2}');
    expect(localStorage.getItem(NAME)).toMatch(/^enc:v1:/);
    expect(await lockAwareStorage.getItem(NAME)).toBe('{"b":2}');
  });

  it("refuses writes and reads while locked, so defaults never overwrite the data", async () => {
    localStorage.setItem(NAME, '{"a":1}');
    await enableLock("correct horse", false);
    const encrypted = localStorage.getItem(NAME);
    lockNow();
    expect(isUnlocked()).toBe(false);
    expect(await lockAwareStorage.getItem(NAME)).toBeNull();
    await lockAwareStorage.setItem(NAME, '{"default":true}');
    expect(localStorage.getItem(NAME)).toBe(encrypted);
  });

  it("unlocks only with the right password", async () => {
    localStorage.setItem(NAME, '{"a":1}');
    await enableLock("correct horse", false);
    lockNow();
    expect(await unlock("wrong password", false)).toBe(false);
    expect(await unlock("correct horse", false)).toBe(true);
    expect(await lockAwareStorage.getItem(NAME)).toBe('{"a":1}');
  });

  it("changes the password, then disables the lock back to plain", async () => {
    localStorage.setItem(NAME, '{"a":1}');
    await enableLock("correct horse", false);
    expect(await changeLockPassword("nope nope", "battery staple")).toBe(false);
    expect(await changeLockPassword("correct horse", "battery staple")).toBe(true);
    lockNow();
    expect(await unlock("correct horse", false)).toBe(false);
    expect(await unlock("battery staple", false)).toBe(true);
    expect(await disableLock("battery staple")).toBe(true);
    expect(isLockEnabled()).toBe(false);
    expect(localStorage.getItem(NAME)).toBe('{"a":1}');
  });

  it("drops the event cache when turned on", async () => {
    localStorage.setItem("overcal:event-cache", "titles");
    await enableLock("correct horse", false);
    expect(localStorage.getItem("overcal:event-cache")).toBeNull();
  });
});

describe("tab resume", () => {
  it("restores the key after a reload within the tab", async () => {
    await enableLock("correct horse", true);
    // A reload keeps sessionStorage but drops the in-memory key.
    const saved = sessionStorage.getItem("overcal:lock-key");
    lockNow();
    sessionStorage.setItem("overcal:lock-key", saved!);
    expect(await resumeFromTab()).toBe(true);
    expect(isUnlocked()).toBe(true);
  });
});

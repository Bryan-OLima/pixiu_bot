import { describe, expect, it } from "vitest";
import { classify, roleOf, type IncomingInfo } from "../src/bot/chat.js";

const base: IncomingInfo = {
  userName: "Fulano",
  isBroadcaster: false,
  isMod: false,
  isVip: false,
  isSubscriber: false,
  sourceChannelId: null,
  channelId: "123",
  isReply: false,
};

describe("roleOf", () => {
  it("escolhe o papel mais alto", () => {
    expect(roleOf(base)).toBe("todos");
    expect(roleOf({ ...base, isSubscriber: true })).toBe("inscritos");
    expect(roleOf({ ...base, isSubscriber: true, isVip: true })).toBe("vips");
    expect(roleOf({ ...base, isVip: true, isMod: true })).toBe("mods");
    expect(roleOf({ ...base, isMod: true, isBroadcaster: true })).toBe("broadcaster");
  });
});

describe("classify", () => {
  it("ignora as mensagens do próprio bot, sem diferenciar maiúsculas", () => {
    expect(classify({ ...base, userName: "Pixiu_Bot" }, "pixiu_bot")).toEqual({ ignore: "own" });
  });

  it("ignora mensagens de outro canal no Shared Chat", () => {
    expect(classify({ ...base, sourceChannelId: "999" }, "pixiu_bot")).toEqual({ ignore: "shared" });
  });

  it("ignora replies", () => {
    expect(classify({ ...base, isReply: true }, "pixiu_bot")).toEqual({ ignore: "reply" });
  });

  it("aceita mensagem do próprio canal, com sourceChannelId igual ao canal", () => {
    expect(classify({ ...base, sourceChannelId: "123" }, "pixiu_bot")).toEqual({ ignore: null, userName: "fulano", role: "todos" });
  });
});

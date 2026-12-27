import { expect, test, vi } from "vitest";

import { getClient, getToken, isToken, openDao } from "./chain";

test("a token cannot hide characters in its name or fill the page with it", async () => {
  const metadata = vi.spyOn(getClient(), "getTokenMetadata");
  metadata.mockResolvedValue({ contract: "con_fake", name: "L".repeat(400), symbol: "XIAN\u200b" } as never);
  expect(await getToken("con_fake")).toEqual({ contract: "con_fake", name: `${"L".repeat(39)}…`, symbol: "XIAN" });
  metadata.mockResolvedValue({ contract: "con_empty", name: "\u200b", symbol: null } as never);
  expect(await getToken("con_empty")).toEqual({ contract: "con_empty", name: "con_empty", symbol: "con_empty" });
});

test("a node that stops answering does not make a DAO or a token disappear", async () => {
  const methods = vi.spyOn(getClient(), "getContractMethods").mockRejectedValue(new Error("request failed"));
  vi.spyOn(getClient(), "getChainId").mockResolvedValue("xian-local"); // The client remembers it.
  await expect(openDao("con_club")).rejects.toThrow("request failed");
  await expect(isToken("con_token")).rejects.toThrow("request failed");
  methods.mockResolvedValue([]);
  expect(await openDao("con_club")).toBeNull();
  expect(await isToken("con_token")).toBe(false);
});

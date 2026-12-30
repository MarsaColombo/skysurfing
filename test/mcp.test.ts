import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const { whenQuiet } = await import("../src/mcp.ts");

test("the island closes once the client has stopped using tools, not between two of them, and after a failure too", async () => {
  let closed = 0;
  const around = whenQuiet(() => { closed++; }, 60);
  const slow = around(() => wait(150));
  await around(async () => {}); // ends while the other still runs
  await wait(80); assert.equal(closed, 0, "one is still running");
  await slow; await wait(20); await around(async () => {});
  await wait(40); assert.equal(closed, 0, "the next came before the pause was over");
  await wait(60); assert.equal(closed, 1);
  await assert.rejects(around(async () => { throw new Error("no"); }));
  await wait(90); assert.equal(closed, 2);
});

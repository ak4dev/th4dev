import { describe, expect, it, vi } from "vitest";
import { createLatestOnly } from "../latest-only";

const setup = () => {
  const send = vi.fn<(request: string) => void>();
  return { send, queue: createLatestOnly(send) };
};

describe("createLatestOnly", () => {
  it("sends the first request straight away", () => {
    const { send, queue } = setup();
    queue.ask("a");
    expect(send.mock.calls).toEqual([["a"]]);
  });

  it("sends only the last of those that arrive while one is out", () => {
    // A drag asks at every stop, and only the stop it ends on matters
    const { send, queue } = setup();
    for (const request of ["a", "b", "c", "d"]) queue.ask(request);
    expect(send.mock.calls).toEqual([["a"]]);
    queue.answered();
    expect(send.mock.calls).toEqual([["a"], ["d"]]);
    queue.answered();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("says which request each answer belongs to", () => {
    const { queue } = setup();
    queue.ask("a");
    queue.ask("b");
    expect(queue.answered()).toBe("a");
    expect(queue.answered()).toBe("b");
    expect(queue.answered()).toBeNull();
  });

  it("is ready again once everything is answered", () => {
    const { send, queue } = setup();
    queue.ask("a");
    queue.answered();
    queue.ask("b");
    expect(send).toHaveBeenLastCalledWith("b");
  });
});

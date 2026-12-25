import { beforeEach, expect, test } from "vitest";
import { session } from "../lib/store";
import { toast, ToastStatus } from "./toast";

/** What the status region holds now. */
const shown = () => ToastStatus().props.children as null | { key: unknown; props: { children: string } };

beforeEach(() => { session.value = "in"; });

test("a message with undo is gone when the sign-in ends, and does not come back for the next person", () => {
  toast("Removed", { undo: () => {} });
  expect(shown()!.props.children).toBe("Removed");
  session.value = "out";
  expect(shown()).toBeNull();
  toast("ICA added", { undo: () => {} }); // the save was on its way when the sign-in ended
  expect(shown()).toBeNull();
  toast("Sent again");
  expect(shown()!.props.children).toBe("Sent again");
  session.value = "in";
  toast("Removed", { undo: () => {} });
  session.value = "loading"; // someone else signed in, in another tab
  expect(shown()).toBeNull();
});

test("the same message twice in a row is new each time, so that it is read aloud again", () => {
  toast("Removed");
  const { key } = shown()!;
  toast("Removed");
  expect(shown()!.key).not.toBe(key);
});

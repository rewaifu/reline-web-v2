import { cleanup, mount } from "@rezejs/testing-library";
import { afterEach, expect, it } from "vitest";
import { NodesContext, NodesDispatchContext } from "~/context/contexts";
import { setLocale } from "~/lib/i18n";
import { uiRegistry } from "~/lib/ui/registry";
import { StackToolbar } from "./stack-toolbar";

afterEach(cleanup);

it("has a place for plugins right after the summary of the stack", () => {
  setLocale("en");
  const dispose = uiRegistry.slot("stack.summary", () => <b>more</b>);
  const { el } = mount(() => (
    <NodesContext value={[]}>
      <NodesDispatchContext value={() => undefined}>
        <StackToolbar
          phone
          leftOpen={false}
          rightOpen={false}
          onToggleLeft={() => undefined}
          onToggleRight={() => undefined}
          onSelect={() => undefined}
        />
      </NodesDispatchContext>
    </NodesContext>
  ));
  const place = el.querySelector("b")?.closest("p + div");
  dispose();
  expect(place?.previousElementSibling?.textContent).toBe(
    "0 nodes · 0 enabled",
  );
});

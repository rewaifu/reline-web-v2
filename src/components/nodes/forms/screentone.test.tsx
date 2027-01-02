import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fire, mount, tick } from "@rezejs/testing-library";
import { store } from "reze-js";
import { NodesDispatchContext } from "~/context/contexts";
import { createNodesDispatch } from "~/context/reducer";
import { convertToPure } from "~/lib/convert";
import { t } from "~/lib/i18n";
import { sanitizeNodes } from "~/lib/node-shape";
import { ScreentoneForm } from "./screentone";

vi.mock("@floating-ui/dom", () => ({
  computePosition: async () => ({ x: 0, y: 0 }),
  autoUpdate: () => () => {},
  flip: () => ({}),
  offset: () => ({}),
  shift: () => ({}),
  size: () => ({}),
}));

const setup = (options: Record<string, unknown>) => {
  const nodes = store(sanitizeNodes([{ type: "screentone", options }]));
  const view = mount(() => (
    <NodesDispatchContext value={createNodesDispatch(nodes)}>
      <ScreentoneForm node={nodes[0]} />
    </NodesDispatchContext>
  ));
  const field = (label: string) =>
    [...view.el.querySelectorAll("label")]
      .find((el) => el.textContent === label)
      ?.parentElement?.querySelector("input");
  return {
    scale: () => field(t("form.screentone.ssaaScale"))!,
    filter: () => field(t("form.screentone.ssaaFilter")),
    sent: () => convertToPure(nodes).nodes[0].options,
  };
};

describe("SSAA filter", () => {
  afterEach(cleanup);

  it("offers the filters of the runner and sends none until one is picked", () => {
    const { filter, sent } = setup({ ssaa_scale: 2 });
    expect(filter()?.value).toBe("shamming4");
    expect(sent().ssaa_filter).toBeUndefined();

    fire(filter()!, "focus");
    tick();
    const offered = [...document.querySelectorAll("[role=option]")];
    expect(offered.map((el) => el.textContent)).toEqual(
      [
        "nearest box sbox4 sbox8 linear slinear4 slinear8",
        "hamming shamming4 shamming8 catmullrom scatmullrom4 scatmullrom8",
        "mitchell smitchell4 smitchell8 lanczos slanczos4 slanczos8",
        "gauss sgauss4 sgauss8",
      ].flatMap((names) => names.split(" ")),
    );

    fire(
      offered.find((el) => el.textContent === "lanczos")!,
      "click",
    );
    tick();
    expect(filter()?.value).toBe("lanczos");
    expect(sent()).toMatchObject({ ssaa_scale: 2, ssaa_filter: "lanczos" });
  });

  it("is there only with a scale", () => {
    const { scale, filter } = setup({ ssaa_scale: 0, ssaa_filter: "box" });
    expect(filter()).toBeUndefined();
    scale().value = "1";
    fire(scale(), "input");
    tick();
    expect(filter()?.value).toBe("box");
  });
});

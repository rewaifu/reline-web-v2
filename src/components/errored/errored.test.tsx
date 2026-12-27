import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fire, mount, settle, tick } from "@rezejs/testing-library";
import { dynamic, effect, Show, signal, type JSX } from "reze-js";
import { Errored } from "~/components/errored/errored";

afterEach(cleanup);

const Boom = (): JSX.Element => {
  throw new Error("boom");
};
const Fine = () => <b>fine</b>;

const message = (error: () => unknown) => (
  <p>caught {(error() as Error).message}</p>
);

describe("Errored", () => {
  it("catches a component that throws while rendering", () => {
    const view = mount(() => (
      <Errored fallback={message}>
        <Boom />
      </Errored>
    ));
    expect(view.el.textContent).toBe("caught boom");
  });

  it("catches a dynamic child that throws on its first render", async () => {
    const Dyn = dynamic(() => Boom);
    const view = mount(() => (
      <Errored fallback={message}>
        <Dyn />
      </Errored>
    ));
    await settle();
    expect(view.el.textContent).toBe("caught boom");
  });

  it("catches a Show branch that throws when it opens", async () => {
    let open = signal(false);
    const view = mount(() => (
      <Errored fallback={message}>
        <i>ok</i>
        <Show when={open}>
          <Boom />
        </Show>
      </Errored>
    ));
    expect(view.el.textContent).toBe("ok");
    open = true;
    tick();
    await settle();
    expect(view.el.textContent).toBe("caught boom");
  });

  it("catches a binding that throws on a later update", async () => {
    let level = signal(0);
    const risky = () => {
      if (level > 0) throw new Error("late");
      return "fine";
    };
    const view = mount(() => (
      <Errored fallback={message}>
        <b>{risky()}</b>
      </Errored>
    ));
    expect(view.el.textContent).toBe("fine");
    level = 1;
    tick();
    await settle();
    expect(view.el.textContent).toBe("caught late");
  });

  it("keeps function children reactive", () => {
    let open = signal(false);
    let which = signal(true);
    const A = () => <u>a</u>;
    const B = () => <s>b</s>;
    const Pick = dynamic(() => (which ? A : B));
    const view = mount(() => (
      <Errored fallback={message}>
        <Show when={open}>
          <em>shown</em>
        </Show>
        <Pick />
      </Errored>
    ));
    expect(view.el.textContent).toBe("a");
    open = true;
    tick();
    tick();
    expect(view.el.textContent).toBe("showna");
    which = false;
    tick();
    tick();
    expect(view.el.textContent).toBe("shownb");
    open = false;
    tick();
    tick();
    expect(view.el.textContent).toBe("b");
  });

  it("builds the fallback once: a click in it is not lost", async () => {
    let level = signal(0);
    const risky = () => {
      if (level > 0) throw new Error("late");
      return "fine";
    };
    const Toggle = () => {
      let open = signal(false);
      return (
        <button type="button" onClick={() => (open = !open)}>
          {open ? "open" : "closed"}
        </button>
      );
    };
    const built = { early: 0, late: 0 };
    // each in an element of its own: function siblings are re-read together
    const view = mount(() => (
      <>
        <div>
          <Errored
            fallback={() => {
              built.early += 1;
              return <Toggle />;
            }}
          >
            <Boom />
          </Errored>
        </div>
        <div>
          <Errored
            fallback={() => {
              built.late += 1;
              return <Toggle />;
            }}
          >
            <b>{risky()}</b>
          </Errored>
        </div>
      </>
    ));
    level = 1;
    await settle();
    const buttons = [...view.el.querySelectorAll("button")];
    for (const button of buttons) fire(button, "click");
    await settle();
    expect(buttons.map((button) => button.textContent)).toEqual([
      "open",
      "open",
    ]);
    expect([...view.el.querySelectorAll("button")]).toEqual(buttons);
    expect(built).toEqual({ early: 1, late: 1 });
  });

  it("stops what the body had started before it threw", async () => {
    let beat = signal(0);
    const seen: number[] = [];
    const Listener = () => {
      effect(() => {
        seen.push(beat);
      });
      return <i>listening</i>;
    };
    mount(() => (
      <Errored fallback={message}>
        <Listener />
        <Boom />
      </Errored>
    ));
    beat = 1;
    await settle();
    expect(seen).toEqual([0]);
  });

  it("stops the body when it fails later, or leaves the page", async () => {
    let beat = signal(0);
    let level = signal(0);
    const seen: string[] = [];
    const Listener = (props: { name: string }) => {
      effect(() => {
        seen.push(`${props.name} ${beat}`);
      });
      return <i>listening</i>;
    };
    const risky = () => {
      if (level > 0) throw new Error("late");
      return "fine";
    };
    const failing = mount(() => (
      <Errored fallback={message}>
        <Listener name="failing" />
        <b>{risky()}</b>
      </Errored>
    ));
    const leaving = mount(() => (
      <Errored fallback={message}>
        <Listener name="leaving" />
      </Errored>
    ));
    level = 1;
    await settle();
    expect(failing.el.textContent).toBe("caught late");
    leaving.dispose();
    seen.length = 0;
    beat = 1;
    await settle();
    expect(seen).toEqual([]);
  });

  it("shows the first of several failures", async () => {
    let level = signal(0);
    const risky = (name: string) => () => {
      if (level > 0) throw new Error(name);
      return name;
    };
    const [first, second] = [risky("first"), risky("second")];
    const view = mount(() => (
      <Errored fallback={message}>
        <b>{first()}</b>
        <b>{second()}</b>
      </Errored>
    ));
    level = 1;
    await settle();
    expect(view.el.textContent).toBe("caught first");
  });

  it("leaves a healthy body alone", () => {
    const Dyn = dynamic(() => Fine);
    const view = mount(() => (
      <Errored fallback={message}>
        <Dyn />
      </Errored>
    ));
    expect(view.el.textContent).toBe("fine");
  });
});

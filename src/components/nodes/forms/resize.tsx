import type { StackNode } from "~/types/node";
import { Show } from "reze-js";
import * as v from "valibot";
import type { Component } from "~/types/component";
import { FilterType, ResizeType } from "~/types/enums";
import {
  useNodeForm,
  NumberRow,
  SelectRow,
  CheckRow,
  SliderRow,
  ComboboxRow,
} from "./shared";
import type { ResizeNodeOptions, ResizeSizeParam } from "~/types/options";
import {
  percentToShare,
  RESIZE_MODE_PARAMS as MODE_PARAMS,
} from "~/types/options/resize";
import { t } from "~/lib/i18n";
import { storage } from "~/lib/storage";
import styles from "./forms.module.scss";

type FormProps = { node: StackNode };

const STASH_KEY = "reline-web:resize-stash";
const MIN_SIDE = 3;
const MAX_WIDTH = 16_384;
const MAX_HEIGHT = 65_500;

/** What each mode was last set to. The percent is a slider, and a slider cannot
 * look empty: it starts at a half. */
const Stash = v.fallback(
  v.object({
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    percent: v.optional(v.pipe(v.number(), v.transform(percentToShare)), 0.5),
  }),
  { percent: 0.5 },
);

export const ResizeForm: Component<FormProps> = (props) => {
  const form = useNodeForm(() => props.node);
  const options = () => form.options() as ResizeNodeOptions;
  const type = () => options().resize_type;
  const percent = () => {
    const share = options().percent;
    // rounded: 0.29 * 100 is 28.999999999999996
    return share === undefined ? undefined : Math.round(share * 10_000) / 100;
  };

  const changeType = (next: ResizeType) => {
    const current = options();
    const stash = v.parse(Stash, storage.getJson(STASH_KEY));
    for (const key of ["width", "height", "percent"] as const) {
      const value = current[key];
      if (value !== undefined) stash[key] = value;
    }
    storage.setJson(STASH_KEY, stash);
    // clear every size param, then put back the ones the new mode owns —
    // Object.assign in the reducer overwrites with undefined, which the
    // serializer drops from the node options
    const patch: Partial<ResizeNodeOptions> = { resize_type: next };
    const put = (key: ResizeSizeParam, value: number | undefined) => {
      if (key === "width") patch.width = value;
      else if (key === "height") patch.height = value;
      else patch.percent = value;
    };
    for (const key of ["width", "height", "percent"] as const)
      put(key, undefined);
    for (const key of MODE_PARAMS[next]) put(key, current[key] ?? stash[key]);
    form.set(patch as Partial<ResizeNodeOptions>);
  };

  return (
    <div class={styles.form}>
      <SelectRow
        label={t("form.resize.type")}
        value={type()}
        items={Object.values(ResizeType)}
        onChange={(value) => changeType(value as ResizeType)}
      />
      <Show when={type() === ResizeType.BY_WIDTH}>
        <NumberRow
          label={t("form.resize.width")}
          option="width"
          value={options().width}
          min={MIN_SIDE}
          max={MAX_WIDTH}
          step={128}
          onInput={(width) => form.set({ width })}
        />
      </Show>
      <Show when={type() === ResizeType.BY_HEIGHT}>
        <NumberRow
          label={t("form.resize.height")}
          option="height"
          value={options().height}
          min={MIN_SIDE}
          max={MAX_HEIGHT}
          step={128}
          onInput={(height) => form.set({ height })}
        />
      </Show>
      <Show when={type() === ResizeType.ABSOLUTE}>
        <div class={styles.grid2}>
          <NumberRow
            label={t("form.resize.width")}
            option="width"
            value={options().width}
            min={MIN_SIDE}
            max={MAX_WIDTH}
            step={128}
            onInput={(width) => form.set({ width })}
          />
          <NumberRow
            label={t("form.resize.height")}
            option="height"
            value={options().height}
            min={MIN_SIDE}
            max={MAX_HEIGHT}
            step={128}
            onInput={(height) => form.set({ height })}
          />
        </div>
      </Show>
      <Show when={type() === ResizeType.PERCENT}>
        <SliderRow
          label={t("form.resize.percent")}
          option="percent"
          value={percent()}
          min={1}
          max={100}
          fractions
          onInput={(shown) => form.set({ percent: shown / 100 })}
        />
      </Show>
      <ComboboxRow
        label={t("form.resize.filter")}
        value={options().filter}
        items={Object.values(FilterType)}
        onChange={(filter) => form.set({ filter: filter as FilterType })}
      />
      <Show when={type() === ResizeType.BY_WIDTH}>
        <CheckRow
          label={t("form.resize.spread")}
          checked={options().spread}
          onChange={(spread) => form.set({ spread })}
        />
      </Show>
      <Show when={type() === ResizeType.BY_WIDTH && options().spread}>
        <NumberRow
          label={t("form.resize.spreadSize")}
          option="spread_size"
          value={options().spread_size}
          min={MIN_SIDE}
          max={MAX_WIDTH}
          step={1}
          onInput={(spread_size) => form.set({ spread_size })}
        />
      </Show>
    </div>
  );
};

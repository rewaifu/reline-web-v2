import { signal, useContext } from "reze-js";
import { NodesContext, NodesDispatchContext } from "~/context/contexts";
import { createNode } from "~/lib/nodes";
import { placeFor } from "~/lib/pipeline/order";
import { NodesActionType } from "~/types/actions";
import type { NodeType } from "~/types/enums";
import type { StackNode } from "~/types/node";

/**
 * Adds a node of the given type to the stack and selects it.
 * Shared by the left panel and the phone stack panel: a phone hides the node
 * list, so the stack itself has to be able to grow. Takes the wire type, not
 * the displayed name: identity must never come from text the language
 * switcher rewrites.
 */
export const useAddNode = (onSelect: (uid: string) => void) => {
  const nodes = useContext(NodesContext);
  const dispatch = useContext(NodesDispatchContext);
  return (type: NodeType) => {
    const node = createNode(type, false);
    if (node === undefined) return;
    dispatch({
      type: NodesActionType.ADD,
      payload: node,
      index: placeFor(type, nodes),
    });
    onSelect(node.uid);
  };
};

/** By the clock: `detail` is always 1 in Safari on iOS. */
const DOUBLE_CLICK_MS = 300;
const REMOVAL_PAUSE_MS = 100;
let clickedAt = -Infinity;
let doubled = false;
window.addEventListener(
  "click",
  ({ timeStamp }) => {
    doubled = timeStamp - clickedAt < DOUBLE_CLICK_MS;
    clickedAt = timeStamp;
  },
  true,
);

let paused = signal(false);
export const removalPaused = () => paused;

/**
 * Removes a node, but not with the second half of a double click that began
 * elsewhere: the first one may have just moved a bin under the pointer.
 */
export const useRemoveNode = () => {
  const dispatch = useContext(NodesDispatchContext);
  return (uid: string) => {
    if (doubled || paused) return;
    // the next click on a bin is one more of a row, not a double one
    clickedAt = -Infinity;
    paused = true;
    setTimeout(() => (paused = false), REMOVAL_PAUSE_MS);
    dispatch({ type: NodesActionType.DELETE, payload: uid });
  };
};

/**
 * Enables or disables a node. Reachable from the node list and from the node
 * card — both must refuse to disable the last enabled node, or the pipeline
 * would have nothing left to run.
 */
export const useToggleEnabled = () => {
  const nodes = useContext(NodesContext);
  const dispatch = useContext(NodesDispatchContext);
  return (node: StackNode, enabled: boolean) => {
    if (
      !enabled &&
      nodes.filter((n) => n.enabled !== false && n.uid !== node.uid).length ===
        0
    )
      return;
    dispatch({
      type: NodesActionType.CHANGE,
      payload: { uid: node.uid, enabled },
    });
  };
};

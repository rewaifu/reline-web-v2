/** Wording owned by the app chrome: the node card and node list headers, the
 * add-node menu knob and the workspace top bar. */

export const ru = {
  chrome: {
    panels: "Панели",
    columns: {
      left: "Узлы",
      middle: "Стек",
      right: "Настройки",
    },
    stack: {
      summary: "Нод: {count} · включено: {on}",
      collapseAll: "Свернуть все ноды",
      expandAll: "Развернуть все ноды",
      togglePanel: "Панель «{label}»",
    },
    resizeColumn: "Изменить ширину: {label}",
    reorderTitle: "Перетащите или нажмите ↑ / ↓",
    reorder: "Изменить порядок ноды",
    reorderNamed: "Изменить порядок: {name}",
    rename: "Переименовать ноду",
    nodeName: "Имя ноды",
    collapse: "Свернуть ноду",
    remove: "Удалить ноду",
    removeNamed: "Удалить {name}",
    enable: "Включить {name}",
    swap: "Заменить ноду",
    swapNamed: "Заменить {name}",
    swapPick: "Тип ноды",
    addNode: "Добавить ноду",
    searchNode: "Найти ноду…",
    /* Shown by the error boundary around the workspace. Solid 2 halts the
     * whole reactive system on an uncaught error, so this screen is the
     * difference between "one form broke" and "every input on the page is
     * dead". */
    crash: {
      title: "Интерфейс сломался",
      hint: "Состояние нод сохранено. Перезагрузите страницу. Если ошибка повторяется, её могут вызывать сами ноды: скопируйте отчёт и сбросьте их.",
      reload: "Перезагрузить страницу",
      resetNodes: "Сбросить ноды и перезагрузить",
      resetNodesAsk:
        "Сбросить все ноды? Сохранённая конфигурация будет удалена.",
      /* The reactive-system watchdog: the page is alive but nothing on it
       * reacts any more, so this has to explain what happened without a UI. */
      halted: "Интерфейс перестал реагировать",
      haltedHint:
        "Страница открыта, но ни один элемент не отвечает: внутренняя ошибка остановила обновления. Ноды сохранены. Перезагрузите страницу, а если это повторится, отправьте отчёт разработчику.",
      lastError: "Последняя ошибка:",
      disablePlugins: "Выключить плагины и перезагрузить",
    },
  },
};

export const en: typeof ru = {
  chrome: {
    panels: "Panels",
    columns: {
      left: "Nodes",
      middle: "Stack",
      right: "Settings",
    },
    stack: {
      summary: "{count} nodes · {on} enabled",
      collapseAll: "Collapse all nodes",
      expandAll: "Expand all nodes",
      togglePanel: "“{label}” panel",
    },
    resizeColumn: "Resize: {label}",
    reorderTitle: "Drag, or press ↑ / ↓",
    reorder: "Reorder node",
    reorderNamed: "Reorder: {name}",
    rename: "Rename node",
    nodeName: "Node name",
    collapse: "Collapse node",
    remove: "Delete node",
    removeNamed: "Delete {name}",
    enable: "Enable {name}",
    swap: "Swap node",
    swapNamed: "Swap {name}",
    swapPick: "Node type",
    addNode: "Add node",
    searchNode: "Find a node…",
    crash: {
      title: "The interface broke",
      hint: "Your nodes are saved. Reload the page. If the error comes back, the nodes themselves may cause it: copy the report and reset them.",
      reload: "Reload the page",
      resetNodes: "Reset nodes and reload",
      resetNodesAsk:
        "Reset every node? The saved configuration will be deleted.",
      halted: "The interface stopped responding",
      haltedHint:
        "The page is open, but nothing on it reacts: an internal error stopped the updates. Your nodes are saved. Reload the page, and if it happens again, send the report to the developer.",
      lastError: "Last error:",
      disablePlugins: "Turn plugins off and reload",
    },
  },
};

/** App-wide wording: field labels, placeholders, control names. Values that
 * live inside a select are the raw wire strings and are never translated. */

export const ru = {
  ui: {
    select: "Выберите…",
    moreTabs: "Другие вкладки",
    noMatches: "Ничего не найдено",
    noSuggestions: "Подсказок нет. {reason}",
    waitingModels: "Ожидание списка моделей от раннера…",
    waitingFolder: "Ожидание содержимого папки от раннера…",
    openOptions: "Открыть список",
    increase: "Увеличить {label}",
    decrease: "Уменьшить {label}",
  },
};

export const en: typeof ru = {
  ui: {
    select: "Select…",
    moreTabs: "More tabs",
    noMatches: "Nothing found",
    noSuggestions: "No suggestions. {reason}",
    waitingModels: "Waiting for the model list from the runner…",
    waitingFolder: "Waiting for the folder contents from the runner…",
    openOptions: "Open options",
    increase: "Increase {label}",
    decrease: "Decrease {label}",
  },
};

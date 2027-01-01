/** The settings panel: its four tabs, the code view, presets and the run
 * controls. Messages the runner itself produces live in `run.ts`. */

export const ru = {
  panel: {
    tabs: {
      instructions: "Инструкции",
      code: "Код",
      presets: "Пресеты",
      run: "Запуск",
      plugins: "Плагины",
    },
    language: "Язык · Language",
    instructions: {
      empty:
        "Выберите ноду, чтобы увидеть её инструкцию. Ноды обрабатываются сверху вниз: чтение → обработка → запись.",
    },
    code: {
      json: "Конфиг JSON",
      issues:
        "Ноды не собрались и выгружены как есть, запуск с ними отключён — {nodes}",
      apply: "Применить правку",
      cancel: "Отменить правку",
      dropAsk: "Правка кода не применена и пропадёт. Продолжить?",
      replaceAsk:
        "Пока вы правили код, ноды изменились. Заменить их вашим текстом?",
      edit: "Править код",
      import: "Импортировать конфиг",
      importTitle: "Импортировать конфиг из файла",
      copy: "Скопировать код",
      download: "Скачать конфиг",
      downloadTitle: "Скачать конфиг файлом",
    },
    presets: {
      label: "Пресеты:",
      aria: "Пресет",
      namePlaceholder: "Название пресета",
      save: "Сохранить",
      overwriteAsk: "Это название уже занято. Перезаписать пресет?",
      saveFailed:
        "Браузер не дал сохранить пресет. Скачайте конфиг файлом на вкладке «Код»",
      remove: "Удалить",
      removeNamed: "Удалить пресет {name}",
      removeAsk: "Удалить пресет «{name}»? Вернуть его будет нельзя.",
      disk: {
        idle: "Диск раннера: не синхронизировано",
        syncing: "Диск раннера: синхронизация…",
        synced: "Пресеты сохраняются на диск раннера",
        off: "Раннер не хранит пресеты: на нём не задана папка (RELINE_PRESETS_DIR)",
        failed: "Диск раннера недоступен — пресеты пока только в браузере",
        sync: "Синхронизировать с диском раннера",
      },
      hide: "Скрыть стоковый пресет",
      restore: "Вернуть стоковые ({count})",
      description: {
        default: "Стандартный конвейер со всеми шагами",
        mangascale:
          "Конфиг для mangascale-моделей: семейство MangaJanai и wtp_MangaScale_GfisrV2",
        "atdl3-ssaa": "4x_dwtp_ds_atdl3 + Dot 7 SSAA 2",
        "moesrv2-ssaa": "4x_dwtp_ds_moesr_v2 + Dot 7 SSAA 2",
        "color-mosrl": "Цветной пресет с моделью umzi_digital_art_mosr_l",
        "color-smosr": "Цветной пресет с моделью enhancr_da_smosr_v1",
        "color-heavy": "Цветной пресет с моделью IllustrationJanaiV3",
        "psd-to-png": "Конвертирует PSD в PNG",
        user: "Пользовательский пресет",
      },
    },
    tabBroken:
      "Эта вкладка сломалась: внутренняя ошибка. Остальное работает, ноды сохранены. Откройте её ещё раз или перезагрузите страницу.",
    status: {
      applied: "Конфиг применён",
      imported: "Импортирован файл «{name}»",
      presetApplied: "Пресет «{name}» применён",
      invalidJson: "Некорректный JSON: {detail}",
      notConfig: "Это не конфиг Reline: в нём нет списка нод «nodes»",
      noNodes: "В конфиге нет нод: применять нечего",
      badEntry:
        "Конфиг не прочитан: запись {number} в списке «{list}» не похожа на ноду",
      badNode: "Конфиг не прочитан. {node}. {detail}",
      copyFailed:
        "Браузер не дал скопировать. Выделите текст конфига или скачайте его файлом",
    },
    legacy: {
      notice: "конфиг старого формата перенесён — {details}",
      models: "модель {names} переведена на имя вместо пути",
      urls: "ссылки из базы: {names}",
      missing: "ссылка не найдена: {names}",
      unarchives: "распаковка: {names}",
      waiting:
        "Конфиг старого формата: загрузка списка моделей с раннера, чтобы найти ссылки…",
      linkAtRun:
        "раннер не прислал список моделей, ссылку поищу при запуске: {names}",
      noList:
        "раннер не прислал список моделей, поэтому модель осталась путём: {names}. Когда он ответит, импортируйте исходный конфиг ещё раз",
      stackChanged:
        "Конфиг не применён: пока он ждал раннер, ноды изменились. Импортируйте его ещё раз",
    },
    run: {
      address: "Адрес запуска",
      start: "▶ Запустить",
      resume: "⟳ Продолжить",
      runId: "Прогон {run}",
      stop: "■ Стоп",
      giveUp: "Не ждать",
      codeEdited: "Правка на вкладке «Код» не применена: прогон пойдёт без неё",
      connecting: "Подключение…",
      journal: "Журнал запуска",
      clearJournal: "Очистить журнал",
    },
  },
};

export const en: typeof ru = {
  panel: {
    tabs: {
      instructions: "Instructions",
      code: "Code",
      presets: "Presets",
      run: "Run",
      plugins: "Plugins",
    },
    language: "Язык · Language",
    instructions: {
      empty:
        "Pick a node to see its instructions. Nodes run top to bottom: read → process → write.",
    },
    code: {
      json: "Config JSON",
      issues:
        "These nodes could not be built and are exported as they are; running with them is blocked — {nodes}",
      apply: "Apply edit",
      cancel: "Discard edit",
      dropAsk:
        "Your edit of the code is not applied and will be lost. Continue?",
      replaceAsk:
        "The nodes changed while you were editing the code. Replace them with your text?",
      edit: "Edit code",
      import: "Import config",
      importTitle: "Import config from a file",
      copy: "Copy code",
      download: "Download config",
      downloadTitle: "Download config as a file",
    },
    presets: {
      label: "Presets:",
      aria: "Preset",
      namePlaceholder: "Preset name",
      save: "Save",
      overwriteAsk: "This name is taken. Overwrite the preset?",
      saveFailed:
        "The browser refused to save the preset. Download the config as a file on the Code tab",
      remove: "Delete",
      removeNamed: "Delete preset {name}",
      removeAsk: "Delete the preset “{name}”? It cannot be brought back.",
      disk: {
        idle: "Runner disk: not synced",
        syncing: "Runner disk: syncing…",
        synced: "Presets are saved to the runner's disk",
        off: "The runner stores no presets: no folder is set on it (RELINE_PRESETS_DIR)",
        failed:
          "The runner's disk is unavailable — presets are in the browser only for now",
        sync: "Sync with the runner's disk",
      },
      hide: "Hide stock preset",
      restore: "Restore stock ({count})",
      description: {
        default: "The standard pipeline with every step",
        mangascale:
          "Config for mangascale models: the MangaJanai family and wtp_MangaScale_GfisrV2",
        "atdl3-ssaa": "4x_dwtp_ds_atdl3 + Dot 7 SSAA 2",
        "moesrv2-ssaa": "4x_dwtp_ds_moesr_v2 + Dot 7 SSAA 2",
        "color-mosrl": "Colour preset with the umzi_digital_art_mosr_l model",
        "color-smosr": "Colour preset with the enhancr_da_smosr_v1 model",
        "color-heavy": "Colour preset with the IllustrationJanaiV3 model",
        "psd-to-png": "Converts PSD to PNG",
        user: "User preset",
      },
    },
    tabBroken:
      "This tab broke: an internal error. The rest works and your nodes are saved. Open it again or reload the page.",
    status: {
      applied: "Config applied",
      imported: "Imported the file “{name}”",
      presetApplied: "Preset “{name}” applied",
      invalidJson: "Invalid JSON: {detail}",
      notConfig: "This is not a Reline config: it has no “nodes” list",
      noNodes: "The config has no nodes: there is nothing to apply",
      badEntry:
        "The config was not read: entry {number} of the “{list}” list does not look like a node",
      badNode: "The config was not read. {node}. {detail}",
      copyFailed:
        "The browser refused to copy. Select the config text or download it as a file",
    },
    legacy: {
      notice: "legacy config migrated — {details}",
      models: "model {names} moved from a path to a name",
      urls: "links from the database: {names}",
      missing: "no link found: {names}",
      unarchives: "unarchive: {names}",
      waiting:
        "Legacy config: waiting for the runner's model list to find the links…",
      linkAtRun:
        "the runner did not send the model list, the link will be looked up at the start of a run: {names}",
      noList:
        "the runner did not send the model list, so the model is still a path: {names}. Import the original config again once it answers",
      stackChanged:
        "The config was not applied: the nodes changed while it waited for the runner. Import it again",
    },
    run: {
      address: "Run address",
      start: "▶ Start",
      resume: "⟳ Resume",
      runId: "Run {run}",
      stop: "■ Stop",
      giveUp: "Don’t wait",
      codeEdited:
        "Your edit on the Code tab is not applied: the run goes without it",
      connecting: "Connecting…",
      journal: "Run journal",
      clearJournal: "Clear the journal",
    },
  },
};

/** What a failure means and what to do about it, by the code the runner sends
 * (the tables in `WS_API.md`). `title` is one line and never holds a value:
 * the thing it is about (a path, a model) is put after it, the rest goes under it
 * as `fact` lines — so a runner that leaves a value out cannot break a sentence.
 * Only `output_exists` names two folders, see `failureLine`.
 *
 * The keys of `code` are the codes themselves, those of `reason` are what the runner
 * writes there; what this file does not know is shown as the runner said it. */

export const ru = {
  failure: {
    copyReport: "Скопировать отчёт",
    copied: "Отчёт скопирован",
    copyFailed:
      "Браузер не дал скопировать. Выделите текст отчёта и скопируйте",
    reportNote:
      "Если совет не помог, отправьте отчёт разработчику. В нём есть пути к папкам и конфиг, адрес раннера скрыт",
    details: "Что в отчёте",
    line: "{title}: {subject}",
    andMore: "{names} и ещё {rest}",
    legacyHint:
      "Раннер не прислал описания: скорее всего, он старой версии. Обновите его, чтобы видеть причину и совет",
    unknownHint:
      "Редактор не знает этой ошибки: раннер новее. Обновите страницу, а если не поможет, отправьте отчёт разработчику",
    place: {
      node: "{name} (нода {number})",
      image: "изображение {image}",
      done: "готово {done} из {total}",
    },
    step: {
      download: "Скачивание модели",
      unarchive: "Распаковка архива",
      cleandir: "Очистка папки",
      psd_postprocess: "Сборка PSD",
    },
    fact: {
      result: "Новая папка: {value}",
      holds: "Внутри лежит: {value}",
      source: "Папка исходников: {value}",
      folder: "Папка моделей: {value}",
      url: "Ссылка: {value}",
      status: "Ответ сервера: {value}",
      files: "Файлов других форматов: {value}",
      tools: "Подойдёт любая из программ: {value}",
      reason: "Причина: {value}",
      path: "Путь: {value}",
      received: "Получено {received} из {total}",
      count: "Файлов: {count}",
      names: "Файлы: {names}",
      someNames: "Например: {names}",
    },
    reason: {
      "not a link": "это не ссылка",
      "the link opens a web page": "по ссылке открывается веб-страница",
      "neither a model nor an archive": "это не модель и не архив",
      "no such model in the archive": "в архиве нет такой модели",
    },
    code: {
      empty_pipeline: {
        title: "Запускать нечего: в конфиге нет включённых нод",
        hint: "Включите хотя бы чтение и запись папки",
      },
      no_reader: {
        title: "Нет ноды, которая читает изображения",
        hint: "Добавьте или включите «Чтение папки» в начале стека",
      },
      no_writer: {
        title: "Результат некуда сохранять",
        hint: "После каждого чтения папки нужна своя «Запись папки»: добавьте её или включите",
      },
      extra_reader: {
        title: "Второе чтение подряд без записи",
        hint: "После каждого чтения папки нужна своя «Запись папки»: добавьте её или включите. Либо уберите лишнее чтение",
      },
      extra_writer: {
        title: "Записи нечего сохранять",
        hint: "Перед каждой записью папки нужно своё «Чтение папки»: добавьте его или включите. Либо уберите лишнюю запись",
      },
      unknown_node: {
        title: "Раннер не знает такую ноду",
        hint: "Обновите раннер или уберите ноду из стека. Ноду плагина должен поддерживать и раннер",
      },
      bad_options: {
        title: "Раннер не принял настройки ноды",
        hint: "Проверьте значения в ноде. Если они верные, обновите раннер: он может не знать эту настройку",
      },
      clean_refused: {
        title: "Папка не очищена",
        hint: "Очистка удалила бы нужные файлы, поэтому раннер ничего не тронул и остановился. Укажите для результата отдельную папку или выключите «Очищать папку перед запуском»",
      },
      same_folder: {
        title: "Чтение и запись идут в одну папку",
        hint: "Укажите для записи другую папку, например output внутри неё",
      },
      path_not_set: {
        title: "Не указан путь к папке",
        hint: "Заполните «Путь к папке» в этой ноде",
      },
      path_not_set_source: {
        title: "Не указана папка исходников для PSD",
        hint: "Заполните «Папка исходников» в ноде записи или выключите PSD",
      },
      path_not_found: {
        title: "Папка или файл не найдены",
        hint: "Путь ищется на машине раннера, а не на вашем компьютере. Проверьте, что он написан верно, а диск с этой папкой подключён",
      },
      path_not_found_midway: {
        title: "Папка пропала во время прогона",
        hint: "Её удалили, переименовали или отключился диск. Верните папку и запустите снова",
      },
      path_conflict: {
        title: "По этому пути лежит файл, а нужна папка",
        hint: "Укажите другой путь. Чтобы распаковать архив, положите его в отдельную папку, укажите её и включите «Распаковка архивов»",
      },
      no_permission: {
        title: "Нет доступа к файлу или папке",
        hint: "Выберите другую папку или дайте к ней доступ пользователю, от имени которого запущен раннер",
      },
      disk_full: {
        title: "На диске раннера закончилось место",
        hint: "Освободите место или укажите папку на другом диске",
      },
      storage_lost: {
        title: "Диск перестал отвечать",
        hint: "Так бывает, когда отключается Google Диск, сетевая папка или внешний диск. Подключите его и запустите снова",
      },
      drive_not_mounted: {
        title: "Диск не подключён",
        hint: "Подключите его на машине раннера и запустите снова. Если он подключён, проверьте, что эта папка существует",
      },
      no_images: {
        title: "В папке нет изображений",
        hint: "Проверьте путь. Раннер узнаёт изображения по расширению, например .png или .jpg. Если они лежат во вложенных папках, включите «Рекурсивно», а если в архивах — «Распаковка архивов»",
      },
      images_unreadable: {
        title: "Ни одно изображение не открылось",
        hint: "Файлы повреждены или в формате, который раннер не читает. Пересохраните их в PNG или JPEG",
      },
      model_not_set: {
        title: "В апскейле не выбрана модель",
        hint: "Выберите модель из списка или включите «Своя модель» и укажите путь к файлу",
      },
      model_not_found: {
        title: "Модель не найдена",
        hint: "Выберите модель из списка. Если это своя модель, проверьте путь: файл должен лежать на машине раннера",
      },
      model_invalid: {
        title: "Файл модели не открывается",
        hint: "Файл повреждён или это не модель. Выберите другую модель. Если эта из списка, удалите её файл на машине раннера, и она скачается заново",
      },
      model_unsupported: {
        title: "Раннер не поддерживает эту модель",
        hint: "Обновите раннер или выберите другую модель",
      },
      download_refused: {
        title: "Сервер не отдал модель",
        hint: "Ссылка устарела или закрыта. Выберите модель из списка заново или скачайте файл вручную и укажите путь к нему как «Своя модель»",
      },
      download_unreachable: {
        title: "Не удалось скачать модель",
        hint: "Раннер не достучался до сайта с моделью. Проверьте интернет на его машине и запустите снова",
      },
      download_incomplete: {
        title: "Модель скачалась не полностью",
        hint: "Соединение оборвалось, недокачанный файл не сохранён. Запустите снова",
      },
      download_not_model: {
        title: "По ссылке лежит не модель",
        hint: "Выберите модель из списка заново или скачайте файл вручную и укажите путь к нему как «Своя модель»",
      },
      archive_invalid: {
        title: "Архив не распаковался",
        hint: "Архив повреждён, закрыт паролем или загружен не весь. Загрузите его заново со всеми частями или распакуйте сами и уберите из папки",
      },
      archive_tool_missing: {
        title: "На раннере нет программы для этого архива",
        hint: "Установите программу на машину раннера или перепакуйте архив в zip",
      },
      archive_folder_exists: {
        title: "Папки для архивов уже есть",
        hint: "Ничего не распаковано. Оставьте что-то одно, папку или архив, и запустите снова",
      },
      cuda_unavailable: {
        title: "Раннер не видит видеокарту NVIDIA",
        hint: "Включите «Разрешить апскейл на CPU» в апскейле (это намного медленнее) или запустите раннер на машине с видеокартой. В облаке видеокарту обычно включают в настройках машины",
      },
      cuda_error: {
        title: "Видеокарта вернула ошибку",
        hint: "Перезапустите раннер. Если повторяется, обновите на его машине драйвер NVIDIA и torch",
      },
      out_of_memory: {
        title: "Не хватило видеопамяти",
        hint: "Уменьшите «Размер плитки» в апскейле, например вдвое. Если выбран метод no_tiling, переключите его на exact. Помогает и закрыть другие программы, которые занимают видеокарту",
      },
      out_of_memory_cpu: {
        title: "На раннере закончилась оперативная память",
        hint: "Уменьшите «Размер плитки» в апскейле или закройте другие программы на машине раннера",
      },
      node_failed: {
        title: "Нода не обработала изображение",
        hint: "Проверьте настройки ноды и сам файл. Если с ними всё в порядке, отправьте отчёт разработчику",
      },
      internal: {
        title: "Внутренняя ошибка раннера",
        hint: "Отправьте отчёт разработчику: по нему видно, где сломалось",
      },
      busy: {
        title: "Раннер занят другим прогоном, ваш не запущен",
        hint: "Дождитесь, пока он закончится. «Продолжить» покажет, как он идёт",
      },
      already_running: {
        title: "Прогон уже идёт",
        hint: "Дождитесь его окончания или остановите",
      },
      invalid_config: {
        title: "Раннер не понял конфиг",
        hint: "Обновите раннер: он может быть старше редактора. Если не поможет, отправьте отчёт разработчику",
      },
      invalid_request: {
        title: "Раннер не принял запрос",
        hint: "Обновите раннер и страницу. Если не поможет, отправьте отчёт разработчику",
      },
      invalid_frame: {
        title: "Раннер не разобрал сообщение редактора",
        hint: "Обновите раннер и страницу. Если не поможет, отправьте отчёт разработчику",
      },
      unknown_method: {
        title: "Раннер не знает такого запроса",
        hint: "Обновите раннер: он старше редактора",
      },
      unknown_run: {
        title: "Раннер не помнит этот прогон",
        hint: "Он закончился давно, раннер перезапускали или запуск до него не дошёл. Если результат неполный, укажите его папку в ноде «Запись папки», включите «Пропускать готовые страницы» и запустите снова",
      },
      no_active_run: {
        title: "На раннере ничего не запущено",
        hint: "Прогон уже закончился. Проверьте папку с результатом",
      },
      presets_off: {
        title: "Раннер не хранит пресеты",
        hint: "Запустите его с --presets-dir или задайте RELINE_PRESETS_DIR",
      },
      models_unavailable: {
        title: "Раннер не получил список моделей",
        hint: "Проверьте интернет на его машине. Уже скачанную модель можно указать путём, включив «Своя модель»",
      },
      output_exists: {
        title: "Папка {folder} уже есть, результат будет записан в {result}",
        hint: "Чтобы добавить в прежнюю папку недостающие страницы, включите «Пропускать готовые страницы». Чтобы начать заново, включите «Очищать папку перед запуском»: прежние файлы удалятся",
      },
      archive_beside: {
        title: "Рядом с папкой чтения лежит архив",
        hint: "Если нужны страницы из него, а в папке чтения их ещё нет, положите архив внутрь неё",
      },
      archives_same_name: {
        title: "Архивы с одинаковыми именами будут распакованы в разные папки",
        hint: "Если страницы в них одни и те же, удалите лишнюю папку, чтобы не обрабатывать их дважды",
      },
      pages_same_name: {
        title:
          "Страницы с одинаковыми именами сохранятся с двойным расширением",
        hint: "Например, 001.jpg при записи в PNG станет 001.jpg.png. Если это одна и та же страница, оставьте в папке чтения один файл, чтобы не обрабатывать её дважды",
      },
      files_skipped: {
        title: "Эти файлы не изображения и будут пропущены",
        hint: "Раннер узнаёт изображения по расширению. Если среди этих файлов есть страница, допишите к её имени .png или .jpg, а если нужны страницы из архива, включите «Распаковка архивов»",
      },
      images_skipped: {
        title: "Пропущены изображения",
        hint: "Они не открылись, в результате этих страниц нет. Файлы повреждены или в формате, который раннер не читает",
      },
      clean_incomplete: {
        title: "Папка очищена не полностью",
        hint: "Часть файлов удалить не вышло, они остались рядом с новыми",
      },
      files_deleted: {
        title: "Очистка папки удалила не только изображения",
        hint: "С Google Диска их можно вернуть из корзины в течение 30 дней, с обычного диска они удалены навсегда",
      },
      psd_skipped: {
        title: "Часть PSD не собрана",
        hint: "Обработанные изображения этих страниц остались на месте. Проверьте их исходники, а если с ними всё в порядке, отправьте отчёт разработчику",
      },
      psd_none: {
        title: "PSD не собраны",
        hint: "Раннер не нашёл исходников ни для одной страницы. Проверьте, что в этой папке лежат целые png, jpg, webp, bmp или tiff, а для страниц из подпапки — в подпапке с тем же именем",
      },
    },
  },
};

export const en: typeof ru = {
  failure: {
    copyReport: "Copy the report",
    copied: "Report copied",
    copyFailed:
      "The browser refused to copy. Select the report text and copy it",
    reportNote:
      "If the advice did not help, send the report to the developer. It has folder paths and the config; the runner's address is hidden",
    details: "What is in the report",
    line: "{title}: {subject}",
    andMore: "{names} and {rest} more",
    legacyHint:
      "The runner sent no description: it is probably an old version. Update it to see the cause and the advice",
    unknownHint:
      "The editor does not know this error: the runner is newer. Reload the page, and if that does not help, send the report to the developer",
    place: {
      node: "{name} (node {number})",
      image: "image {image}",
      done: "{done} of {total} done",
    },
    step: {
      download: "Model download",
      unarchive: "Unpacking the archive",
      cleandir: "Cleaning the folder",
      psd_postprocess: "PSD assembly",
    },
    fact: {
      result: "New folder: {value}",
      holds: "It holds: {value}",
      source: "Source folder: {value}",
      folder: "Models folder: {value}",
      url: "Link: {value}",
      status: "The server answered: {value}",
      files: "Files of other formats: {value}",
      tools: "Any of these programs will do: {value}",
      reason: "Cause: {value}",
      path: "Path: {value}",
      received: "Received {received} of {total}",
      count: "Files: {count}",
      names: "Files: {names}",
      someNames: "For example: {names}",
    },
    reason: {
      "not a link": "not a link",
      "the link opens a web page": "the link opens a web page",
      "neither a model nor an archive": "neither a model nor an archive",
      "no such model in the archive": "no such model in the archive",
    },
    code: {
      empty_pipeline: {
        title: "Nothing to run: the config has no enabled nodes",
        hint: "Enable at least a folder reader and a folder writer",
      },
      no_reader: {
        title: "No node reads images",
        hint: "Add or enable “Folder Reader” at the top of the stack",
      },
      no_writer: {
        title: "The result has nowhere to go",
        hint: "Every folder reader needs a “Folder Writer” after it: add one or enable it",
      },
      extra_reader: {
        title: "A second reader in a row without a writer",
        hint: "Every folder reader needs a “Folder Writer” after it: add or enable one, or remove the extra reader",
      },
      extra_writer: {
        title: "The writer has nothing to save",
        hint: "Every folder writer needs a “Folder Reader” before it: add or enable one, or remove the extra writer",
      },
      unknown_node: {
        title: "The runner does not know this node",
        hint: "Update the runner or remove the node from the stack. A plugin's node has to be supported by the runner too",
      },
      bad_options: {
        title: "The runner refused the node's options",
        hint: "Check the values in the node. If they are right, update the runner: it may not know this option",
      },
      clean_refused: {
        title: "The folder was not cleaned",
        hint: "Cleaning would have deleted files you need, so the runner touched nothing and stopped. Give the result a folder of its own or turn off “Clean folder before run”",
      },
      same_folder: {
        title: "Reading and writing use the same folder",
        hint: "Write to another folder, for example to output inside it",
      },
      path_not_set: {
        title: "No folder path",
        hint: "Fill in “Path to folder” in this node",
      },
      path_not_set_source: {
        title: "No source folder for the PSD",
        hint: "Fill in “Source folder” in the writer node or turn PSD off",
      },
      path_not_found: {
        title: "Folder or file not found",
        hint: "The path is looked up on the runner's machine, not on your computer. Check that it is spelled right and that the disk with this folder is mounted",
      },
      path_not_found_midway: {
        title: "The folder disappeared during the run",
        hint: "It was deleted or renamed, or its disk was disconnected. Bring the folder back and run again",
      },
      path_conflict: {
        title: "This path is a file, but a folder is needed",
        hint: "Enter another path. To unpack an archive, put it in a folder of its own, enter that folder and turn on “Unarchive”",
      },
      no_permission: {
        title: "No access to the file or folder",
        hint: "Pick another folder or give access to the user the runner runs as",
      },
      disk_full: {
        title: "The runner's disk is full",
        hint: "Free some space or pick a folder on another disk",
      },
      storage_lost: {
        title: "The disk stopped answering",
        hint: "This happens when Google Drive, a network folder or an external disk disconnects. Connect it and run again",
      },
      drive_not_mounted: {
        title: "The disk is not mounted",
        hint: "Mount it on the runner's machine and run again. If it is mounted, check that this folder exists",
      },
      no_images: {
        title: "The folder has no images",
        hint: "Check the path. The runner tells images by their extension, such as .png or .jpg. Turn on “Recursive” if they are in subfolders, and “Unarchive” if they are in archives",
      },
      images_unreadable: {
        title: "Not a single image could be opened",
        hint: "The files are damaged or in a format the runner cannot read. Save them again as PNG or JPEG",
      },
      model_not_set: {
        title: "The upscale has no model",
        hint: "Pick a model from the list, or turn on “Own model” and enter the path to the file",
      },
      model_not_found: {
        title: "Model not found",
        hint: "Pick a model from the list. If it is your own model, check the path: the file has to be on the runner's machine",
      },
      model_invalid: {
        title: "The model file cannot be opened",
        hint: "The file is damaged or is not a model. Pick another model. If this one is from the list, delete its file on the runner's machine, and it will be downloaded again",
      },
      model_unsupported: {
        title: "The runner does not support this model",
        hint: "Update the runner or pick another model",
      },
      download_refused: {
        title: "The server did not give the model",
        hint: "The link is outdated or closed. Pick the model from the list again, or download the file yourself and enter its path as “Own model”",
      },
      download_unreachable: {
        title: "The model could not be downloaded",
        hint: "The runner could not reach the site with the model. Check the internet on its machine and run again",
      },
      download_incomplete: {
        title: "The model was not downloaded completely",
        hint: "The connection dropped and the partial file was not kept. Run again",
      },
      download_not_model: {
        title: "The link does not lead to a model",
        hint: "Pick the model from the list again, or download the file yourself and enter its path as “Own model”",
      },
      archive_invalid: {
        title: "The archive could not be unpacked",
        hint: "It is damaged, has a password, or is not complete. Upload it again with all its parts, or unpack it yourself and take it out of the folder",
      },
      archive_tool_missing: {
        title: "The runner has no program for this archive",
        hint: "Install one on the runner's machine or repack the archive as zip",
      },
      archive_folder_exists: {
        title: "The folders for the archives already exist",
        hint: "Nothing was unpacked. Keep one of the two, the folder or the archive, and run again",
      },
      cuda_unavailable: {
        title: "The runner sees no NVIDIA GPU",
        hint: "Turn on “Allow CPU upscale” in the upscale node (much slower) or start the runner on a machine with a GPU. In the cloud the GPU is usually turned on in the settings of the machine",
      },
      cuda_error: {
        title: "The GPU returned an error",
        hint: "Restart the runner. If it happens again, update the NVIDIA driver and torch on its machine",
      },
      out_of_memory: {
        title: "Out of video memory",
        hint: "Lower “Tiler size” in the upscale node, for example by half. If the tiling method is no_tiling, switch it to exact. Closing other programs that use the GPU helps too",
      },
      out_of_memory_cpu: {
        title: "The runner ran out of memory",
        hint: "Lower “Tiler size” in the upscale node or close other programs on the runner's machine",
      },
      node_failed: {
        title: "The node could not process an image",
        hint: "Check the node's options and the file itself. If both are fine, send the report to the developer",
      },
      internal: {
        title: "Internal error of the runner",
        hint: "Send the report to the developer: it shows where things broke",
      },
      busy: {
        title: "The runner is busy with another run; yours was not started",
        hint: "Wait until it ends. “Resume” shows how it is going",
      },
      already_running: {
        title: "A run is already going",
        hint: "Wait until it ends or stop it",
      },
      invalid_config: {
        title: "The runner did not understand the config",
        hint: "Update the runner: it may be older than the editor. If that does not help, send the report to the developer",
      },
      invalid_request: {
        title: "The runner refused the request",
        hint: "Update the runner and reload the page. If that does not help, send the report to the developer",
      },
      invalid_frame: {
        title: "The runner could not read the editor's message",
        hint: "Update the runner and reload the page. If that does not help, send the report to the developer",
      },
      unknown_method: {
        title: "The runner does not know this request",
        hint: "Update the runner: it is older than the editor",
      },
      unknown_run: {
        title: "The runner does not remember this run",
        hint: "It ended long ago, the runner was restarted, or the start never reached it. If the result is not complete, enter its folder in “Folder Writer”, turn on “Skip finished pages” and start again",
      },
      no_active_run: {
        title: "Nothing is running on the runner",
        hint: "The run has already ended. Check the output folder",
      },
      presets_off: {
        title: "The runner stores no presets",
        hint: "Start it with --presets-dir or set RELINE_PRESETS_DIR",
      },
      models_unavailable: {
        title: "The runner has no list of models",
        hint: "Check the internet on its machine. A model you already have can be entered as a path with “Own model” on",
      },
      output_exists: {
        title:
          "The folder {folder} already exists, the result will be written to {result}",
        hint: "To add the missing pages to the old folder, turn on “Skip finished pages”. To start over, turn on “Clean folder before run”: the old files will be deleted",
      },
      archive_beside: {
        title: "An archive lies next to the folder you read from",
        hint: "If you need the pages in it and that folder does not have them yet, put the archive inside the folder",
      },
      archives_same_name: {
        title:
          "Archives with the same name will be unpacked into separate folders",
        hint: "If they hold the same pages, delete the extra folder so that they are not processed twice",
      },
      pages_same_name: {
        title: "Pages with the same name will be saved with a double extension",
        hint: "For example, 001.jpg written as PNG becomes 001.jpg.png. If it is the same page, leave one file in the folder so that it is not processed twice",
      },
      files_skipped: {
        title: "These files are not images and will be skipped",
        hint: "The runner tells images by their extension. If one of these files is a page, add .png or .jpg to its name, and if you need the pages in an archive, turn on “Unarchive”",
      },
      images_skipped: {
        title: "Skipped images",
        hint: "They could not be opened, so these pages are missing from the result. The files are damaged or in a format the runner cannot read",
      },
      clean_incomplete: {
        title: "The folder was not cleaned completely",
        hint: "Some files could not be deleted and are still there next to the new ones",
      },
      files_deleted: {
        title: "Cleaning the folder deleted more than images",
        hint: "On Google Drive they can be restored from the trash for 30 days, on an ordinary disk they are gone for good",
      },
      psd_skipped: {
        title: "Some PSD files were not assembled",
        hint: "The processed images of these pages are still in place. Check their source files, and if they are fine, send the report to the developer",
      },
      psd_none: {
        title: "No PSD was assembled",
        hint: "The runner found no source files for any page. Check that this folder has intact png, jpg, webp, bmp or tiff files, and for pages in a subfolder, in a subfolder of the same name",
      },
    },
  },
};

/** Everything the run area says: the stage titles of `progress` frames, the
 * formatters over them, and the journal lines both WebSocket clients write.
 *
 * Journal lines are stored as keys (not as formatted text) — the log outlives
 * a run, so a line written in Russian must be readable in English the moment
 * the switcher flips. */

export const ru = {
  run: {
    stage: {
      download: "Скачивание моделей",
      unarchive: "Распаковка архивов",
      cleandir: "Очистка папки результата",
      read: "Чтение файлов",
      process: "Обработка изображений",
      write: "Запись результатов",
      psd: "Сборка PSD",
    },
    phase: {
      preprocess: "Предобработка",
      process: "Обработка",
    },
    preparing: "Подготовка…",
    stopping: "Остановка…",
    done: "Завершено",
    doneWarnings: "Завершено. Предупреждений: {count}",
    doneOutput: "Завершено: {output}",
    stopped: "Остановлено",
    error: "Ошибка: {detail}",
    serverError: "Ошибка раннера: {detail}",
    unknown: "неизвестно",
    echoLost: "Соединение потеряно: раннер не отвечает",
    reconnecting: "Переподключение, попытка {attempt}…",
    dialTimeout: "Сервер не ответил на подключение",
    linkState: "Связь с раннером: {state}",
    reconnected: "Соединение восстановлено",
    recovered: "Прогон найден",
    reattached: "Подключено к прогону, кадры идут",
    nothingToRecover: "На сервере нет активного прогона",
    reconnectFailed: "Связь не восстановилась за {time} · {url} — {state}",
    reconnectFailedHint:
      "Если раннер работает, прогон продолжается. Когда связь вернётся, нажмите «Продолжить»",
    dialFailed: "Не удалось подключиться · {url} — {state}",
    noWebSocket:
      "Раннер отвечает, но соединение для запуска не открылось · {url}",
    noWebSocketHint:
      "Адрес должен заканчиваться на /run. Если он верный, прокси или туннель перед раннером не пропускает WebSocket",
    linkLost: "Прогон недоступен: {state}",
    leftRunner: "Вкладка перешла к другому раннеру",
    badAddress: "Некорректный адрес раннера: {url}",
    badFrame: "По этому адресу отвечает не раннер",
    badFrameHint:
      "Пришло сообщение не в формате раннера. Проверьте адрес: на этом порту может работать другая программа",
    accepted: "Запуск принят сервером",
    pagesReady: "Уже готово страниц: {count} из {total}. Осталось: {left}",
    cancelledEarly: "Отменено до подключения",
    stopNotSent: "Прогон не остановлен: нет связи с раннером",
    stopNotSentHint:
      "Он мог продолжиться. Когда связь вернётся, нажмите «Продолжить», а затем «Стоп»",
    stopLost: "Раннер мог не узнать об остановке: связь с ним пропала",
    stopLostHint:
      "Прогон мог продолжиться. Когда связь вернётся, нажмите «Продолжить», чтобы проверить, идёт ли он",
    stopHeard: "Раннер принял остановку, но итог прогона неизвестен",
    stopHeardHint:
      "Раннер заканчивает текущий шаг и останавливается. Нажмите «Продолжить», чтобы увидеть итог",
    noStopAck: "Раннер не подтвердил остановку",
    noStopAckHint:
      "Прогон мог продолжиться. Нажмите «Продолжить», чтобы проверить, идёт ли он",
    refused: "Запуск отменён: ошибок в конфиге — {count}",
    overtaken: "Запуск отменён: пока шла подготовка, начался другой прогон",
    oldRunner: "Запуск отменён: раннер устарел",
    oldRunnerHint:
      "Обновите раннер. Если он запущен в блокноте, удалите среду выполнения и запустите ячейку ещё раз",
    prepareFailed:
      "{node}: настройки не проверены и оставлены как есть. {detail}",
    spacesCut: "в поле «{field}» убраны лишние пробелы в начале или в конце",
    ws: {
      timeout: "Раннер не ответил вовремя",
      closed: "Нет связи с раннером",
      addressChanged: "Адрес раннера изменился, запрос отменён",
      badAddress: "Некорректный адрес раннера",
      unknownMethod: "Метод {method} не объявлен",
      remote: "Раннер отклонил запрос {method}: {detail}",
      badRequest: "Запрос {method} составлен неверно: {detail}",
      badReply: "Раннер непонятно ответил на запрос {method}: {detail}",
    },
    duration: {
      seconds: "{value} с",
      minutes: "{value} мин",
      minutesSeconds: "{minutes} мин {seconds} с",
      hours: "{value} ч",
      hoursMinutes: "{hours} ч {minutes} мин",
    },
    eta: "осталось ~{time}",
    elapsed: "прошло {time}",
    rate: {
      images: "{value} изобр./с",
      bytes: "{value} {unit}/с",
    },
    units: {
      bytes: "Б",
      kilobytes: "КБ",
      megabytes: "МБ",
      gigabytes: "ГБ",
      terabytes: "ТБ",
    },
  },

  link: {
    title: "Связь",
    check: "Проверить связь",
    checking: "Проверка…",
    busy: "Сейчас идёт прогон {run}",
    unchecked: "Связь ещё не проверялась",
    state: {
      online: "Раннер на связи",
      unknown: "Ссылка не найдена",
      expired: "Ссылка просрочена",
      closed: "Ссылка закрыта",
      gone: "Ссылка больше не действует",
      offline: "Раннер не на связи",
      unreachable: "Туннель оборвался",
      localDown: "Раннер не отвечает за туннелем",
      noNetwork: "Нет соединения с адресом",
      notStarted: "Раннер не отвечает",
      noAnswer: "Сервер не отвечает",
      notRunner: "Это не раннер",
      unverified: "Сервер отвечает, но ответ не прочитать",
      blocked: "Браузер блокирует адрес",
      badAddress: "Некорректный адрес",
    },
    hint: {
      online: "Адрес отвечает, раннер готов принять запуск.",
      unknown:
        "Такую ссылку здесь не публиковали. Проверьте адрес или запустите раннер заново: у быстрого туннеля при каждом запуске новый адрес.",
      expired:
        "Клиент туннеля пропал и не вернулся за время ожидания. Запустите раннер и туннель заново и обновите адрес.",
      closed:
        "Публикацию остановили на стороне раннера. Запустите туннель заново.",
      gone: "Ссылка просрочена или закрыта. Запустите туннель заново и обновите адрес.",
      offline:
        "Туннель на месте, но клиент отключился — он может вернуться. Подождите или проверьте процесс раннера и интернет на его машине.",
      unreachable:
        "Раннер подключён к туннелю, но соединение оборвалось на этом запросе. Обычно проходит само.",
      localDown:
        "Туннель жив, а сервис за ним не принимает соединения: раннер упал или слушает другой порт.",
      noNetwork:
        "Адрес не открывается: нет сети, неверное имя, сертификат или сервер выключен.",
      notStarted:
        "Запустите раннер и проверьте порт в адресе. Если он запущен, разрешите сайту в настройках браузера доступ к локальной сети или возьмите адрес wss://. Если раннер на другой машине, вставьте его адрес.",
      noAnswer:
        "Запрос ушёл, ответа нет. Раннер может быть занят или туннель завис; идущий прогон при этом продолжается.",
      notRunner:
        "Сервер отвечает, но без /health раннера: проверьте адрес или обновите раннер.",
      unverified:
        "Проверьте, что адрес верный, а раннер запущен: туннель может отвечать и без него. Если всё верно, попробуйте запустить прогон.",
      blocked:
        "Страница открыта по https, а раннер — по http. Нужен адрес wss:// (https-туннель).",
      badAddress: "Нужен адрес вида ws://хост:порт/run или wss://хост/run.",
    },
  },
};

export const en: typeof ru = {
  run: {
    stage: {
      download: "Downloading models",
      unarchive: "Unpacking archives",
      cleandir: "Cleaning the output folder",
      read: "Reading files",
      process: "Processing images",
      write: "Writing results",
      psd: "Assembling PSDs",
    },
    phase: {
      preprocess: "Preprocessing",
      process: "Processing",
    },
    preparing: "Preparing…",
    stopping: "Stopping…",
    done: "Finished",
    doneWarnings: "Finished. Warnings: {count}",
    doneOutput: "Finished: {output}",
    stopped: "Stopped",
    error: "Error: {detail}",
    serverError: "Runner error: {detail}",
    unknown: "unknown",
    echoLost: "Connection lost: the runner does not answer",
    reconnecting: "Reconnecting, attempt {attempt}…",
    dialTimeout: "The server did not answer the connection attempt",
    linkState: "Link to the runner: {state}",
    reconnected: "Connection restored",
    recovered: "Run found",
    reattached: "Attached to the run, frames are coming",
    nothingToRecover: "No active run on the server",
    reconnectFailed: "The link did not come back in {time} · {url} — {state}",
    reconnectFailedHint:
      "If the runner is working, the run goes on. Press “Resume” when the link is back",
    dialFailed: "Could not connect · {url} — {state}",
    noWebSocket:
      "The runner answers, but the run connection did not open · {url}",
    noWebSocketHint:
      "The address must end with /run. If it does, the proxy or the tunnel in front of the runner does not let WebSocket through",
    linkLost: "The run cannot be reached: {state}",
    leftRunner: "This tab went over to another runner",
    badAddress: "Invalid runner address: {url}",
    badFrame: "What answers at this address is not a runner",
    badFrameHint:
      "The message is not in the runner's format. Check the address: another program may be using this port",
    accepted: "The server accepted the run",
    pagesReady: "Already finished: {count} of {total} pages. Left: {left}",
    cancelledEarly: "Cancelled before connecting",
    stopNotSent: "The run was not stopped: no link to the runner",
    stopNotSentHint:
      "It may still be going. When the link is back, press “Resume” and then “Stop”",
    stopLost: "The runner may not know about the stop: the link to it was lost",
    stopLostHint:
      "The run may still be going. Press “Resume” to check when the link is back",
    stopHeard: "The runner took the stop, but how the run ended is unknown",
    stopHeardHint:
      "The runner finishes the current step and stops. Press “Resume” to see how it ended",
    noStopAck: "The runner did not confirm the stop",
    noStopAckHint: "The run may still be going. Press “Resume” to check",
    refused: "Run cancelled: errors in the config — {count}",
    overtaken: "Run cancelled: another run began during the preparation",
    oldRunner: "Run cancelled: the runner is out of date",
    oldRunnerHint:
      "Update the runner. If it runs in a notebook, delete the runtime and run the cell again",
    prepareFailed:
      "{node}: the settings were not checked and stay as they are. {detail}",
    spacesCut: "removed extra spaces at the start or the end of “{field}”",
    ws: {
      timeout: "The runner did not answer in time",
      closed: "No link to the runner",
      addressChanged: "The runner's address changed, the request was cancelled",
      badAddress: "Invalid runner address",
      unknownMethod: "Method {method} is not declared",
      remote: "The runner refused the {method} request: {detail}",
      badRequest: "The {method} request is malformed: {detail}",
      badReply: "The runner's answer to {method} makes no sense: {detail}",
    },
    duration: {
      seconds: "{value} s",
      minutes: "{value} min",
      minutesSeconds: "{minutes} min {seconds} s",
      hours: "{value} h",
      hoursMinutes: "{hours} h {minutes} min",
    },
    eta: "{time} left",
    elapsed: "{time} elapsed",
    rate: {
      images: "{value} img/s",
      bytes: "{value} {unit}/s",
    },
    units: {
      bytes: "B",
      kilobytes: "KB",
      megabytes: "MB",
      gigabytes: "GB",
      terabytes: "TB",
    },
  },

  link: {
    title: "Link",
    check: "Check the link",
    checking: "Checking…",
    busy: "A run is going: {run}",
    unchecked: "The link has not been checked yet",
    state: {
      online: "The runner is online",
      unknown: "Link not found",
      expired: "Link expired",
      closed: "Link closed",
      gone: "The link is no longer valid",
      offline: "The runner is offline",
      unreachable: "The tunnel dropped",
      localDown: "The runner does not answer behind the tunnel",
      noNetwork: "Cannot connect to the address",
      notStarted: "The runner does not answer",
      noAnswer: "The server does not answer",
      notRunner: "This is not a runner",
      unverified: "The server answers, but the answer cannot be read",
      blocked: "The browser blocks the address",
      badAddress: "Invalid address",
    },
    hint: {
      online: "The address answers and the runner can take a run.",
      unknown:
        "This link was never published here. Check the address or restart the runner: a quick tunnel gets a new address every time.",
      expired:
        "The tunnel client vanished and did not come back in time. Restart the runner and the tunnel and update the address.",
      closed:
        "Publishing was stopped on the runner's side. Start the tunnel again.",
      gone: "The link expired or was closed. Start the tunnel again and update the address.",
      offline:
        "The tunnel is there but its client disconnected — it may come back. Wait, or check the runner process and the internet on its machine.",
      unreachable:
        "The runner is connected to the tunnel, but the connection dropped on this request. It usually passes by itself.",
      localDown:
        "The tunnel is alive but the service behind it refuses connections: the runner crashed or listens on another port.",
      noNetwork:
        "The address does not open: no network, a wrong name, a certificate problem or the server is off.",
      notStarted:
        "Start the runner and check the port in the address. If it is running, allow this site to access the local network in the browser settings or use a wss:// address. If the runner is on another machine, paste its address.",
      noAnswer:
        "The request left and nothing came back. The runner may be busy or the tunnel stalled; a run in progress keeps going.",
      notRunner:
        "The server answers, but without the runner's /health: check the address or update the runner.",
      unverified:
        "Check that the address is right and the runner is running: a tunnel can answer without it. If all is right, try to start a run.",
      blocked:
        "The page is on https and the runner is on http. Use a wss:// address (an https tunnel).",
      badAddress: "Use an address like ws://host:port/run or wss://host/run.",
    },
  },
};

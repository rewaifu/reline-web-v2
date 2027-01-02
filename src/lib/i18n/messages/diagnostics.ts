/** Findings of the pipeline validator (`~/lib/pipeline`): what is wrong with
 * the stack the user is building, shown on the card, in the run tab and in the
 * journal when a run is refused. */

export const ru = {
  diag: {
    title: "Проблемы конфига",
    empty: "В стеке нет нод",
    noneEnabled: "Все ноды выключены — запускать нечего",
    at: "{node}: {finding}",
    noReader: "Нет включённой ноды чтения папки",
    noWriter: "Нет включённой ноды записи — результат некуда сохранить",
    beforeReader: "Не выполнится, потому что стоит перед чтением",
    afterWriter: "Не выполнится, потому что стоит после записи",
    secondReader:
      "Не выполнится, потому что это второе чтение подряд без записи",
    secondWriter:
      "Не выполнится, потому что это вторая запись подряд без чтения",
    turnedInputs: "Нижний порог входа выше верхнего: страница выйдет негативом",
    turnedOutputs:
      "Нижний порог выхода выше верхнего: страница выйдет негативом",
    field: "Поле «{field}»: {detail}",
    required: "Заполните «{field}»",
    tooSmall: "«{field}»: нужно значение больше {min}",
    notWhole: "«{field}»: нужно целое число",
    badCharacter: "«{field}»: путь содержит недопустимый символ «{character}»",
    sameFolder: "Чтение и запись идут в одну папку",
    writeInside: "Писать в output внутри неё",
    modelNotListed: "Модели «{model}» нет в списке",
    ownModelOff: "Для пути к файлу включите «Своя модель»",
    orphan:
      "Тип «{type}» не определён в этой сборке — раннер может его не знать",
    validateFailed: "Проверка ноды не выполнилась: {detail}",
    convertFailed: "Нода не собралась в конфиг: {detail}",
    exportFailed: "Конфиг не удалось превратить в текст: {detail}",
    errors: "Ошибок: {count}",
    warnings: "Предупреждений: {count}",
  },
};

export const en: typeof ru = {
  diag: {
    title: "Config problems",
    empty: "The stack has no nodes",
    noneEnabled: "Every node is switched off — nothing to run",
    at: "{node}: {finding}",
    noReader: "No enabled folder reader node",
    noWriter: "No enabled writer node — there is nowhere to save the result",
    beforeReader: "Will not run because it comes before the reader",
    afterWriter: "Will not run because it comes after the writer",
    secondReader:
      "Will not run because it is the second reader in a row without a writer",
    secondWriter:
      "Will not run because it is the second writer in a row without a reader",
    turnedInputs: "Low input is above high input: the page will be a negative",
    turnedOutputs:
      "Low output is above high output: the page will be a negative",
    field: "Field “{field}”: {detail}",
    required: "Fill in “{field}”",
    tooSmall: "“{field}” has to be greater than {min}",
    notWhole: "“{field}” has to be a whole number",
    badCharacter:
      "“{field}”: the path contains an invalid character “{character}”",
    sameFolder: "Reading and writing use the same folder",
    writeInside: "Write to an output folder inside it",
    modelNotListed: "The model “{model}” is not in the list",
    ownModelOff: "To use a path to a file, turn on “Own model”",
    orphan:
      "Type “{type}” is not defined in this build — the runner may not know it",
    validateFailed: "The node check did not run: {detail}",
    convertFailed: "The node could not be built into the config: {detail}",
    exportFailed: "The config could not be turned into text: {detail}",
    errors: "Errors: {count}",
    warnings: "Warnings: {count}",
  },
};

export let localizationTable: {[key: string]: string} = {};

export function setLocalizationTable(table: {[key: string]: string}) {
  localizationTable = table;
}

export function loctext(text: string) {
  const lt = localizationTable[text];
  if (lt && lt.length > 0) {
    return lt;
  }
  return text;
}

export function localize() {
  const replaceText = (i: number, element: HTMLElement) => {
    const text = $(element).text();
    if (text && text.length) {
      const newText = loctext(text);
      if (newText != text) {
        $(element).text(newText);
      }
    }
  };
  $('th, div').not('.playerName').each(replaceText);

  $('input').each((i, element) => {
    const text = String($(element).val());
    if (text && text.length) {
      $(element).val(loctext(text));
    }
  });
}

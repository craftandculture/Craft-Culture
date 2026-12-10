/**
 * Save a Vision XML file under the name Vision expects
 *
 * Vision's names are SO…/PA… with the customer code as the suffix and no
 * .xml extension (files ending .xml are deleted by their mail intake), so the
 * file is saved as plain text under exactly that name.
 *
 * @param file - The name and XML from a Vision builder
 */
const downloadVisionFile = (file: { fileName: string; xml: string }) => {
  const url = URL.createObjectURL(new Blob([file.xml], { type: 'text/plain' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.fileName;
  link.click();
  /* Revoked on the next tick: revoking straight after click can cancel the download in Safari */
  setTimeout(() => URL.revokeObjectURL(url), 0);
};

export default downloadVisionFile;

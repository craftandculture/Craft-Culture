export interface ApiKeyEmailInput {
  /** The partner the key is for, as it appears on their record */
  partnerName: string;
  /** The label given to the key, e.g. "POS Integration" */
  keyName: string;
  /** The full key, available only at the moment it is generated */
  key: string;
  /** What the key was granted */
  permissions: readonly string[];
  /** Where the Index is served, e.g. https://wine.craftculture.xyz */
  origin: string;
}

export interface ApiKeyEmail {
  subject: string;
  body: string;
}

/**
 * The email that hands a partner their new API key
 *
 * Written once here so every partner receives the same, complete set of
 * details (the key, how to send it, the endpoints their permissions open,
 * the documentation and a test call) instead of a message typed by hand each
 * time with something left out.
 *
 * Only the sections for the permissions granted are included: a catalogue key
 * is not told about the stock endpoints, which would answer it with a 403.
 * The key itself appears once; the examples use a placeholder, so the secret
 * is not repeated through the message.
 *
 * @example
 *   const { subject, body } = buildApiKeyEmail({
 *     partnerName: 'The Bottle Store',
 *     keyName: 'POS Integration',
 *     key: 'cc_live_…',
 *     permissions: ['read:inventory', 'feed:partner'],
 *     origin: 'https://wine.craftculture.xyz',
 *   });
 *
 * @param input - The partner, the key and what it may read
 * @returns A subject line and a plain-text body
 */
const buildApiKeyEmail = ({
  partnerName,
  keyName,
  key,
  permissions,
  origin,
}: ApiKeyEmailInput): ApiKeyEmail => {
  const base = `${origin.replace(/\/$/, '')}/api/v1`;
  const catalogue = permissions.includes('read:inventory');
  const ownStock = permissions.includes('read:own_stock');

  const sections: string[] = [];

  if (catalogue) {
    sections.push(
      [
        'CATALOGUE AND AVAILABILITY',
        `GET ${base}/catalogue`,
        '  Every wine we hold, one row each, with live availability and trade price. Add ?stock=all for the full list.',
        `GET ${base}/inventory`,
        '  Product reference data, paginated with cursor and limit.',
        `GET ${base}/inventory/{lwin18}`,
        '  A single product by its LWIN-18.',
        '',
        `Documentation: ${origin}/docs/api`,
        `OpenAPI 3.1 description: ${base}/openapi.json`,
      ].join('\n'),
    );
  }

  if (ownStock) {
    sections.push(
      [
        'YOUR STOCK HELD WITH US',
        `GET ${base}/account/stock`,
        '  Your holdings now, per wine and location.',
        `GET ${base}/account/movements`,
        '  Every event on your stock, oldest first.',
        `GET ${base}/account/sales`,
        '  Sales of your wine, oldest first.',
        `GET ${base}/account/reservations`,
        '  Your stock held against orders.',
        '',
        `Documentation: ${origin}/docs/stock-api`,
        `OpenAPI 3.1 description: ${base}/account/openapi.json`,
      ].join('\n'),
    );
  }

  const testPath = catalogue || !ownStock ? '/catalogue?stock=all' : '/account/stock';

  const body = [
    `Dear ${partnerName} team,`,
    '',
    'Your access to the Craft & Culture API is ready. Your key and everything needed to connect are below.',
    '',
    `YOUR API KEY (${keyName})`,
    key,
    '',
    'Please keep this key private: it identifies your company on every request. Store it in your system’s secrets, not in code or shared documents. We keep only a fingerprint of it, so it cannot be sent again; if it is lost or exposed, let us know and we will issue a replacement and switch this one off.',
    '',
    'CONNECTING',
    `Base URL: ${base}`,
    'Send the key with every request in the Authorization header:',
    'Authorization: Bearer YOUR_API_KEY',
    'Requests are limited to 60 a minute per key. The data refreshes every two minutes, so polling every few minutes is plenty.',
    '',
    ...sections.flatMap((section) => [section, '']),
    'A FIRST TEST',
    'Replace YOUR_API_KEY with the key above and run:',
    `curl -H "Authorization: Bearer YOUR_API_KEY" "${base}${testPath}"`,
    '',
    'If you have any questions while connecting, simply reply to this email.',
    '',
    'Kind regards,',
    'Craft & Culture',
  ].join('\n');

  return {
    subject: `Your Craft & Culture API key: ${partnerName}`,
    body,
  };
};

export default buildApiKeyEmail;

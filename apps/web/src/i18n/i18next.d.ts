// Type-checks translation keys against the English catalog: a typo in
// `t('ns:key')` is a compile error. ICU params are not typed.
import 'i18next';
import type { resources } from '@/locales';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common';
    resources: (typeof resources)['en'];
    returnNull: false;
  }
}

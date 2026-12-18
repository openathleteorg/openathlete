import type { EmailLanguage } from '@openathlete/shared';

import { EmailFooter, RenderedEmail } from '../../core/layout';

/** What every email of the sequences receives */
export interface LifecycleEmailProps {
  language: EmailLanguage;
  name?: string;
  /** Who signs */
  signature: string;
  footer: EmailFooter;
}

export interface LifecycleEmail extends RenderedEmail {
  subject: string;
}

export function greeting(language: EmailLanguage, name?: string) {
  switch (language) {
    case 'FR':
      return name ? `Bonjour ${name},` : 'Bonjour,';
    case 'EN':
      return name ? `Hi ${name},` : 'Hi,';
    case 'IT':
      return name ? `Ciao ${name},` : 'Ciao,';
    case 'ES':
      return name ? `Hola, ${name}:` : 'Hola:';
    case 'PT_BR':
      return name ? `Olá, ${name},` : 'Olá,';
    case 'DE':
      return name ? `Hallo ${name},` : 'Hallo,';
    case 'PL':
      return name ? `Cześć ${name},` : 'Cześć,';
    case 'NL':
      return name ? `Hoi ${name},` : 'Hoi,';
  }
}

/** The signature of an email the instance's team sends, not a person */
export function teamSignature(language: EmailLanguage, instance: string) {
  switch (language) {
    case 'FR':
      return `L’équipe ${instance}`;
    case 'EN':
      return `The ${instance} team`;
    case 'IT':
      return `Il team di ${instance}`;
    case 'ES':
      return `El equipo de ${instance}`;
    case 'PT_BR':
      return `Equipe ${instance}`;
    case 'DE':
      return `Das ${instance}-Team`;
    case 'PL':
      return `Zespół ${instance}`;
    case 'NL':
      return `Het ${instance}-team`;
  }
}

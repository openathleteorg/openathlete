import type { EmailLanguage } from '@openathlete/shared';

import { button, paragraph, signature } from '../../core/blocks';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';

interface Props extends LifecycleEmailProps {
  /** The subscription page, where the billing portal opens */
  subscriptionUrl: string;
}

const translations: Record<
  EmailLanguage,
  {
    subject: string;
    preview: string;
    body: string;
    fix: string;
    cta: string;
    help: string;
  }
> = {
  FR: {
    subject: "votre paiement n'est pas passé",
    preview: 'Mettez votre carte à jour pour garder votre abonnement.',
    body: "Le paiement de votre abonnement OpenAthlete n'est pas passé : la carte a été refusée ou a expiré.",
    fix: 'Vous pouvez mettre votre carte à jour depuis Réglages > Abonnement. Le paiement sera retenté dans les prochains jours.',
    cta: 'Mettre ma carte à jour',
    help: 'Une question ? Répondez à cet email.',
  },
  EN: {
    subject: 'your payment did not go through',
    preview: 'Update your card to keep your subscription.',
    body: 'The payment for your OpenAthlete subscription did not go through: the card was declined or has expired.',
    fix: 'You can update your card from Settings > Subscription. The payment will be tried again in the coming days.',
    cta: 'Update my card',
    help: 'Any question? Reply to this email.',
  },
  IT: {
    subject: 'il tuo pagamento non è andato a buon fine',
    preview: 'Aggiorna la carta per mantenere il tuo abbonamento.',
    body: 'Il pagamento del tuo abbonamento OpenAthlete non è andato a buon fine: la carta è stata rifiutata o è scaduta.',
    fix: 'Puoi aggiornare la carta da Impostazioni > Abbonamento. Il pagamento verrà riprovato nei prossimi giorni.',
    cta: 'Aggiorna la mia carta',
    help: 'Una domanda? Rispondi a questa email.',
  },
  ES: {
    subject: 'tu pago no se ha podido realizar',
    preview: 'Actualiza tu tarjeta para mantener tu suscripción.',
    body: 'El pago de tu suscripción a OpenAthlete no se ha podido realizar: la tarjeta ha sido rechazada o ha caducado.',
    fix: 'Puedes actualizar tu tarjeta desde Ajustes > Suscripción. El pago se volverá a intentar en los próximos días.',
    cta: 'Actualizar mi tarjeta',
    help: '¿Alguna pregunta? Responde a este correo.',
  },
  PT_BR: {
    subject: 'seu pagamento não foi concluído',
    preview: 'Atualize seu cartão para manter sua assinatura.',
    body: 'O pagamento da sua assinatura do OpenAthlete não foi concluído: o cartão foi recusado ou expirou.',
    fix: 'Você pode atualizar seu cartão em Configurações > Assinatura. O pagamento será tentado novamente nos próximos dias.',
    cta: 'Atualizar meu cartão',
    help: 'Alguma dúvida? Responda a este e-mail.',
  },
  DE: {
    subject: 'deine Zahlung ist fehlgeschlagen',
    preview: 'Aktualisiere deine Karte, um dein Abo zu behalten.',
    body: 'Die Zahlung für dein OpenAthlete-Abo ist fehlgeschlagen: Die Karte wurde abgelehnt oder ist abgelaufen.',
    fix: 'Du kannst deine Karte unter Einstellungen > Abo aktualisieren. Die Zahlung wird in den nächsten Tagen erneut versucht.',
    cta: 'Meine Karte aktualisieren',
    help: 'Fragen? Antworte einfach auf diese E-Mail.',
  },
  PL: {
    subject: 'Twoja płatność nie powiodła się',
    preview: 'Zaktualizuj kartę, aby zachować subskrypcję.',
    body: 'Płatność za Twoją subskrypcję OpenAthlete nie powiodła się: karta została odrzucona lub straciła ważność.',
    fix: 'Kartę możesz zaktualizować w Ustawienia > Subskrypcja. Płatność zostanie ponowiona w najbliższych dniach.',
    cta: 'Zaktualizuj moją kartę',
    help: 'Masz pytanie? Odpowiedz na tę wiadomość.',
  },
  NL: {
    subject: 'je betaling is niet gelukt',
    preview: 'Werk je kaart bij om je abonnement te behouden.',
    body: 'De betaling voor je OpenAthlete-abonnement is niet gelukt: de kaart is geweigerd of verlopen.',
    fix: 'Je kunt je kaart bijwerken via Instellingen > Abonnement. De betaling wordt de komende dagen opnieuw geprobeerd.',
    cta: 'Mijn kaart bijwerken',
    help: 'Een vraag? Beantwoord deze e-mail.',
  },
};

/** Stripe could not charge a renewal: where to update the card */
export function buildPaymentFailedEmail(props: Props): LifecycleEmail {
  const t = translations[props.language];
  return {
    subject: t.subject,
    ...renderEmail({
      language: props.language,
      title: t.subject,
      preview: t.preview,
      footer: props.footer,
      variant: 'letter',
      blocks: [
        paragraph(greeting(props.language, props.name)),
        paragraph(t.body),
        paragraph(t.fix),
        button({ href: props.subscriptionUrl, label: t.cta }),
        paragraph(t.help),
        signature(props.signature),
      ],
    }),
  };
}

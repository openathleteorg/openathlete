import { TrackedLink } from '@/components/site/tracked-link';
import { migrationHelpUrl } from '@/lib/links';
import Link from 'next/link';

import { PLACEMENT, articlePrices } from './prices';

export function ContentEs() {
  const p = articlePrices('es');
  return (
    <div>
      <p>
        Cambiar de herramienta con 20 atletas da miedo por una razón sencilla:
        nadie debe perderse una sesión. Aquí tienes un plan en dos días, basado
        en lo que la importación de OpenAthlete hace de verdad, con lo que lleva
        tiempo y lo que no.
      </p>
      <h2>Antes de empezar: no cortes nada</h2>
      <p>
        Mantén tu herramienta anterior abierta hasta el domingo por la noche. En
        TrainingPeaks, la exportación masiva es una función Premium: exporta
        antes de que termine tu suscripción. Tus atletas siguen entrenando
        durante el cambio, y una exportación más reciente importada después no
        crea nada por duplicado.
      </p>
      <h2>Sábado por la mañana: tu biblioteca</h2>
      <p>
        Crea tu cuenta de entrenador, gratis, y abre Ajustes &gt; Conexiones
        &gt; Importar desde otra plataforma. Importa primero solo en tu
        biblioteca: tus sesiones estructuradas llegan con sus objetivos,
        ordenadas en carpetas.
      </p>
      <p>
        Desde TrainingPeaks, sube las sesiones exportadas en .zwo, .fit, .erg o
        .mrc. Desde intervals.icu, basta una clave de API. Nolio y Final Surge
        exportan una sesión cada vez: empieza por las veinte que más reutilizas.
        El detalle por plataforma:{' '}
        <Link href="/es/switch/trainingpeaks">TrainingPeaks</Link>,{' '}
        <Link href="/es/switch/intervals-icu">intervals.icu</Link>,{' '}
        <Link href="/es/switch/nolio">Nolio</Link>,{' '}
        <Link href="/es/switch/final-surge">Final Surge</Link>.
      </p>
      <h2>Sábado por la tarde: las invitaciones</h2>
      <p>
        Pega tu lista de direcciones o comparte tu enlace de invitación. Un
        atleta sin cuenta recibe un enlace de registro; quien ya tiene cuenta
        acepta con un clic. Diles dos cosas: no pagan nada y conservan su
        historial.
      </p>
      <h2>Sábado por la noche: los relojes</h2>
      <p>
        Cada atleta conecta su reloj y Strava. Strava recupera todo el
        historial, Garmin y Suunto los últimos 30 días. COROS también envía todo
        el historial, pero 50 archivos al día: unos años tardan varios días en
        llegar. Los récords y la carga de entrenamiento se recalculan a partir
        de ahí.
      </p>
      <h2>Domingo: los calendarios</h2>
      <p>
        Desde TrainingPeaks, es una exportación por atleta, unos diez minutos
        cada una: calcula de tres a cuatro horas para veinte atletas. Elige el
        atleta al importar. Sus sesiones planificadas, pasadas y futuras, llegan
        en los mismos días, con los comentarios. Cada importación muestra una
        vista previa antes de crear nada y se deshace con un clic.
      </p>
      <p>
        Desde intervals.icu, un identificador por atleta. Desde Nolio o Final
        Surge no hay calendario que importar: planifica la próxima semana desde
        tu biblioteca, arrastrando las sesiones al calendario de cada uno.
      </p>
      <p>
        El domingo por la noche, comprueba una sesión del lunes en un reloj: las
        sesiones planificadas van a Garmin, COROS y Suunto. Los atletas con
        Polar siguen tus sesiones en su calendario.
      </p>
      <h2>Lo que cuesta</h2>
      <p>
        Tus atletas no pagan nada. Para ti, {p.free} atletas son gratis. Con el
        sexto, Coach se activa solo durante {p.days} días, sin tarjeta, hasta{' '}
        {p.coach} atletas. Para veinte necesitas Coach Pro: {p.coachProYear} al
        año, sin límite de atletas. Contrátalo antes de invitar al decimosexto.
        Es un precio fijo, nunca por atleta. Precios comprobados el 11 de
        diciembre de 2026; el detalle está en la{' '}
        <Link href="/es/coaches">página para entrenadores</Link>.
      </p>
      <h2>No estás solo en el cambio</h2>
      <p>
        ¿Una exportación que se resiste, todo un equipo que traer?{' '}
        <TrackedLink
          href={migrationHelpUrl(PLACEMENT)}
          event="cta_clicked"
          properties={{ placement: PLACEMENT, cta: 'migration_help' }}
        >
          Haz el cambio con nosotros
        </TrackedLink>
        . Nos envías tu exportación y preparamos tu biblioteca y las
        invitaciones.
      </p>
    </div>
  );
}

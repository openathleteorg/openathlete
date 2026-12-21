import Link from 'next/link';

import { ORGANISATION_PILOT } from '@openathlete/shared';

export function ContentEs() {
  return (
    <div>
      <p>
        Una empresa de entrenamiento con ocho entrenadores no son ocho
        entrenadores. Los atletas cambian de entrenador, alguien cubre durante
        las vacaciones, un entrenador jefe revisa los planes, y el atleta se
        inscribe en tu web, no en la de un proveedor de software. La mayoría de
        los programas de entrenamiento están pensados para un entrenador y sus
        atletas, y luego se venden por licencia. Esto es lo que debes comprobar
        al elegir uno para un equipo.
      </p>
      <h2>¿De verdad necesitas una organización?</h2>
      <p>
        Si cada entrenador conserva sus propios atletas, sus propios precios y
        su propio nombre, no: cada entrenador contrata su propio plan Coach, y
        sale más barato. Un club de running o de triatlón que comparte sesiones
        entre sus socios tiene su propio plan Club. Una organización es para un
        equipo cuyos entrenadores comparten atletas, una marca y una
        facturación.
      </p>
      <h2>1. Roles que encajan con tu forma de trabajar</h2>
      <p>
        Propietarios, administradores, entrenadores y asistentes no hacen el
        mismo trabajo. Comprueba que un entrenador puede seguir a cualquier
        atleta de la empresa, que un asistente solo ve a los atletas de sus
        grupos, y que pasar un atleta a otro entrenador conserva todo su
        historial.
      </p>
      <h2>2. Un precio por atletas, no por entrenador</h2>
      <p>
        El precio por licencia te castiga por contratar. Busca un precio fijado
        por el número de atletas, con entrenadores y asistentes sin coste
        adicional, para que sumar un entrenador a tiempo parcial en primavera no
        cambie la factura. Y tus atletas no deberían necesitar una suscripción
        propia para recibir sus sesiones en el reloj.
      </p>
      <h2>3. Tu marca y tu facturación</h2>
      <p>
        Tus atletas compran tu entrenamiento, no una herramienta. Pregunta si
        pueden abrir la plataforma en tu dirección, con tu nombre y tus colores,
        y si una inscripción de pago en tu web puede abrir su cuenta y
        vincularlos con su entrenador. En OpenAthlete, el enlace con la
        facturación funciona con la API documentada que usan nuestras propias
        apps; tu propia marca todavía no está construida y se planifica con las
        primeras organizaciones durante la puesta en marcha. Haz a cada
        proveedor la misma pregunta: ¿qué funciona hoy y qué es una promesa?
      </p>
      <h2>4. Dónde están los datos y cómo salen</h2>
      <p>
        Guardas datos de salud de decenas de personas. Averigua dónde están los
        servidores (OpenAthlete funciona en OVHcloud, en Francia, con copias de
        seguridad cifradas en otro proveedor), lee las condiciones de
        tratamiento de datos y comprueba que toda la empresa puede exportar sus
        datos en un solo archivo. Una herramienta de la que no puedes irte es
        una herramienta que puede subir sus precios.
      </p>
      <h2>5. Un cambio que no detiene el entrenamiento</h2>
      <p>
        Lo difícil de cambiar no es la nueva herramienta, son los datos
        antiguos. El historial se importa desde TrainingPeaks, intervals.icu,
        Strava y Garmin; las bibliotecas de sesiones, desde intervals.icu y
        archivos de entrenamiento. Para todo un equipo, pide ayuda con las
        exportaciones y la lista de invitaciones.{' '}
        <Link href="/es/blog/migrate-coaching-team-in-a-weekend">
          Cómo un entrenador trajo a 20 atletas en un fin de semana
        </Link>
        .
      </p>
      <h2>Pruébalo primero con dos entrenadores</h2>
      <p>
        No traslades toda la empresa de golpe. Empieza con un piloto de{' '}
        {ORGANISATION_PILOT.days} días con {ORGANISATION_PILOT.coaches}{' '}
        entrenadores y sus atletas, y decide con semanas reales a tus espaldas.
        Los precios públicos, lo que funciona hoy y lo que está previsto están
        en la <Link href="/es/organisations">página Organizaciones</Link>.
      </p>
    </div>
  );
}

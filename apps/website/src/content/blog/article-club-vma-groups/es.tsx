import { supporterPriceVars } from '@/lib/supporter-prices';
import Link from 'next/link';

export function ContentEs() {
  const p = supporterPriceVars('es');
  return (
    <div>
      <p>
        Martes, 19:00, en la pista. Treinta corredores, VAM de 12 a 18 km/h, y
        una sola sesión en la pizarra: 10 × 400 m. Para la mitad es demasiado
        rápida, para la otra mitad demasiado fácil, y el entrenador se pasa el
        calentamiento gritando tiempos. Así puedes dar a cada uno la sesión
        adecuada sin escribir treinta.
      </p>
      <h2>Una sesión, en % de VAM</h2>
      <p>
        Escribe la sesión una vez, en porcentaje de VAM: 10 × 400 m al 95 %, un
        minuto de recuperación. El porcentaje es el mismo para todos; el tiempo
        de cada 400 m no. Un corredor a 15 km/h hace los 400 m al 95 % en unos
        1:41, uno a 13 km/h en unos 1:57, uno a 17 km/h en unos 1:29.
      </p>
      <p>
        Si todavía no conoces la VAM de tus socios, empieza con un test: basta
        con correr 6 minutos a tope, el medio Cooper.{' '}
        <Link href="/es/learn/vma">Qué es la VAM y cómo medirla</Link>.
      </p>
      <h2>Grupos por VAM, no por edad</h2>
      <p>
        Divide el club en tres o cuatro grupos de VAM parecida: menos de 13,5,
        de 13,5 a 15,5, 15,5 y más, por ejemplo. Dentro de un grupo, la
        diferencia es lo bastante pequeña para correr juntos, y el entrenador da
        un tiempo por grupo en lugar de uno por corredor.
      </p>
      <p>
        La <Link href="/es/tools/vma-pace-table">tabla de ritmos por VAM</Link>{' '}
        da los tiempos de 100 m a 1.000 m y la distancia en 30 segundos y en un
        minuto, del 80 % al 110 %. Escribe las VAM de tu grupo, separadas por
        comas, e imprime la tabla para la pista.
      </p>
      <h2>Mantener los grupos juntos: correr por tiempo, no por distancia</h2>
      <p>
        El problema de las series de 400 m es que el grupo rápido termina
        primero y espera. Cambia la distancia por un tiempo: 10 × 1:30 al 100 %
        de la VAM. Cada corredor se detiene en su propio cono: unos 325 m a 13
        km/h, 375 m a 15 y 425 m a 17. Todos salen y recuperan a la vez, y la
        sesión sigue siendo una sesión de grupo.
      </p>
      <p>
        Lo mismo vale para el 30/30: al 100 % de la VAM, un corredor a 15 km/h
        recorre 125 m en 30 segundos, uno a 13 unos 108 m, uno a 17 unos 142 m.
        Tres conos, un silbato.
      </p>
      <h2>En el reloj de cada corredor</h2>
      <p>
        En un espacio de club en OpenAthlete, el entrenador planifica la sesión
        para todo un grupo de una vez. Cada corredor la recibe con su propia
        VAM, así que el ritmo en el reloj es el suyo, en Garmin, COROS o Suunto.
        Un corredor sin VAM aparece antes de que llegue la sesión, y el
        entrenador recibe un aviso cuando un objetivo que falta la bloquea.
      </p>
      <p>
        Hazla una sesión semanal del club: la pista del martes llega a los
        calendarios del grupo con cuatro semanas de antelación, los corredores
        dicen si vienen y el entrenador ve cuántos son. Un solo mensaje llega a
        todo el grupo cuando la sesión cambia.
      </p>
      <h2>Lo que le cuesta a un club</h2>
      <p>
        Crear un club es gratis hasta {p.clubAthletes} atletas y {p.clubStaff}{' '}
        entrenadores, y los socios se unen gratis. Por encima, el plan Club
        cuesta {p.clubYear} al año para todo el club, nunca por socio. El
        detalle está en la <Link href="/es/clubs">página de clubes</Link>.
      </p>
    </div>
  );
}

import { supporterPriceVars } from '@/lib/supporter-prices';
import Link from 'next/link';

export function ContentEs() {
  const p = supporterPriceVars('es');
  return (
    <div>
      <p>
        Con cinco atletas, puedes abrir cada calendario todos los días. Con
        veinte, esa costumbre se come tus tardes, y el atleta que te necesitaba
        el martes sigue esperando hasta el viernes. La solución no es trabajar
        más: es una rutina fija, en la que la herramienta te dice a quién mirar
        y tú dedicas tu tiempo a esas personas.
      </p>
      <h2>Lunes por la mañana: ¿quién te necesita?</h2>
      <p>
        Empieza por la vista de equipo, no por los calendarios. Una tabla
        muestra, para cada atleta, las sesiones hechas frente a las
        planificadas, el volumen, el cumplimiento, y la forma física, la fatiga
        y la frescura. Encima, una lista corta de lo que merece una mirada hoy:
        dolor indicado después de una sesión, con dónde y cuánto; varios días
        sin actividad; mensajes que no has leído.
      </p>
      <p>
        Añade alertas en las métricas que te importan, como una frecuencia
        cardiaca en reposo que sube. Después abre solo a los atletas de esa
        lista. La mayoría de los lunes son tres o cuatro personas de veinte.
      </p>
      <h2>Preguntar en lugar de adivinar</h2>
      <p>
        Los números dicen lo que pasó, no cómo se vivió. Un cuestionario corto
        enviado cada semana (fatiga, sueño, estrés, cómo fue la semana) capta lo
        que un reloj nunca registra: un trabajo nuevo, un hijo enfermo, una
        rodilla que duele en las bajadas. Créalo una vez a partir de una
        plantilla, envíalo cada semana desde su calendario y lee las respuestas
        junto al entrenamiento.{' '}
        <Link href="/es/features/athlete-questionnaires">
          Cómo funcionan los cuestionarios para atletas
        </Link>
        .
      </p>
      <h2>Leer nueve días en treinta segundos</h2>
      <p>
        Cuando abres a un atleta al que no has mirado desde hace tiempo, pide un
        resumen: lo que ha ido bien, lo que te necesita, lo que podrías hacer.
        Lee sus sesiones, sus respuestas y sus comentarios desde tu última
        visita. Bajo un comentario, puedes obtener un borrador de respuesta que
        parte de sus palabras. Lo editas y lo envías: nunca se envía nada por
        ti. Estas ayudas para el entrenador vienen con los planes Coach;{' '}
        <Link href="/es/features/ai-coach">
          lo que leen y lo que nunca hacen
        </Link>
        .
      </p>
      <h2>Planificar una vez para varios atletas</h2>
      <p>
        Veinte atletas rara vez necesitan veinte semanas distintas. Escribe una
        sesión o una semana una vez, en porcentajes del umbral, la VAM o el FTP,
        y cópiala a varios atletas: cada uno la recibe en sus propias zonas, y
        ves quién no tiene umbral antes de que llegue. Si escribes tus semanas
        en una nota o una hoja de cálculo, pega el texto o una captura en el
        calendario y revisa las sesiones que crea.
      </p>
      <p>
        Las sesiones van a los relojes Garmin, COROS o Suunto de los atletas.
        Dejas de responder «¿a qué ritmo era?» el sábado por la mañana.
      </p>
      <h2>Viernes: cerrar el ciclo</h2>
      <p>
        Quince minutos el viernes: responde a los comentarios de sesión que
        siguen abiertos, guarda como nota de entrenador lo que un atleta dijo de
        pasada y comprueba que la semana siguiente está planificada para todos.
        El lunes, la vista de equipo vuelve a empezar desde una lista limpia.
      </p>
      <h2>Lo que cuesta</h2>
      <p>
        Tus atletas no pagan nada. Entrenas a {p.free} atletas gratis. Coach
        cuesta {p.coachYear} al año hasta {p.coach} atletas, Coach Pro{' '}
        {p.coachProYear} al año sin límite de atletas, y el primer plan Coach no
        cobra nada durante {p.days} días. Un precio fijo, nunca por atleta: el
        detalle está en la{' '}
        <Link href="/es/coaches">página para entrenadores</Link>, y{' '}
        <Link href="/es/compare/coach-pricing">
          lo que cuestan otros programas de entrenamiento para el mismo grupo
        </Link>
        .
      </p>
    </div>
  );
}

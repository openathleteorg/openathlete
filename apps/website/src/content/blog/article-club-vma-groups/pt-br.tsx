import { supporterPriceVars } from '@/lib/supporter-prices';
import Link from 'next/link';

export function ContentPtBr() {
  const p = supporterPriceVars('pt-br');
  return (
    <div>
      <p>
        Terça, 19h, na pista. Trinta corredores, VAMs de 12 a 18 km/h, e um
        único treino no quadro: 10 × 400 m. Para metade, é rápido demais; para a
        outra metade, fácil demais, e o treinador passa o aquecimento gritando
        tempos. Veja como dar a cada um o treino certo sem escrever trinta.
      </p>
      <h2>Um treino, em % da VAM</h2>
      <p>
        Escreva o treino uma vez, em porcentagem da VAM: 10 × 400 m a 95%, um
        minuto de recuperação. A porcentagem é a mesma para todos; o tempo em
        cada 400 m, não. Um corredor a 15 km/h faz os 400 m a 95% em cerca de
        1:41, um a 13 km/h em cerca de 1:57, um a 17 km/h em cerca de 1:29.
      </p>
      <p>
        Se as VAMs dos seus membros ainda não são conhecidas, comece com um
        teste: uma corrida de 6 minutos no máximo, o meio-Cooper, já basta.{' '}
        <Link href="/pt-br/learn/vma">O que é a VAM e como testá-la</Link>.
      </p>
      <h2>Grupos por VAM, não por idade</h2>
      <p>
        Divida o clube em três ou quatro grupos de VAM próxima: abaixo de 13,5,
        de 13,5 a 15,5, 15,5 ou mais, por exemplo. Dentro de um grupo, a
        diferença é pequena o bastante para correr junto, e o treinador dá um
        tempo por grupo em vez de um por corredor.
      </p>
      <p>
        A{' '}
        <Link href="/pt-br/tools/vma-pace-table">tabela de ritmos por VAM</Link>{' '}
        dá os tempos de 100 m a 1.000 m e a distância em 30 segundos e em um
        minuto, de 80% a 110%. Digite as VAMs do seu grupo, separadas por
        vírgulas, e imprima a tabela para a pista.
      </p>
      <h2>Mantenha os grupos juntos: corra por tempo, não por distância</h2>
      <p>
        O problema das repetições de 400 m é que o grupo rápido termina primeiro
        e espera. Troque a distância por um tempo: 10 × 1:30 a 100% da VAM. Cada
        corredor para no seu próprio cone: cerca de 325 m a 13 km/h, 375 m a 15
        e 425 m a 17. Todos largam e recuperam juntos, e o treino continua sendo
        um treino em grupo.
      </p>
      <p>
        O mesmo vale para o 30/30: a 100% da VAM, um corredor a 15 km/h percorre
        125 m em 30 segundos, um a 13 cerca de 108 m, um a 17 cerca de 142 m.
        Três cones, um apito.
      </p>
      <h2>No relógio de cada corredor</h2>
      <p>
        Em um espaço de clube no OpenAthlete, o treinador planeja o treino para
        um grupo inteiro de uma vez. Cada corredor o recebe com a própria VAM,
        então o ritmo no relógio é o dele, em Garmin, COROS ou Suunto. Um
        corredor sem VAM aparece antes de o treino chegar, e o treinador é
        avisado quando a falta de um alvo o bloqueia.
      </p>
      <p>
        Faça disso um treino semanal do clube: a pista de terça chega aos
        calendários do grupo com quatro semanas de antecedência, os corredores
        dizem se vão, e o treinador vê quantos serão. Uma mensagem chega ao
        grupo inteiro quando o treino muda.
      </p>
      <h2>Quanto custa para um clube</h2>
      <p>
        Criar um clube é grátis até {p.clubAthletes} atletas e {p.clubStaff}{' '}
        treinadores, e os membros entram de graça. Acima disso, o plano Club
        custa {p.clubYear} por ano para o clube inteiro, nunca por membro.
        Detalhes na <Link href="/pt-br/clubs">página para clubes</Link>.
      </p>
    </div>
  );
}

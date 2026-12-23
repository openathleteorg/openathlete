import { supporterPriceVars } from '@/lib/supporter-prices';
import Link from 'next/link';

export function ContentPtBr() {
  const p = supporterPriceVars('pt-br');
  return (
    <div>
      <p>
        Com cinco atletas, dá para abrir todos os calendários todos os dias. Com
        vinte, esse hábito come suas noites, e o atleta que precisava de você na
        terça ainda espera até sexta. A solução não é trabalhar mais: é uma
        rotina fixa, em que a ferramenta diz quem olhar e você dedica seu tempo
        a essas pessoas.
      </p>
      <h2>Segunda de manhã: quem precisa de você?</h2>
      <p>
        Comece pela visão geral da equipe, não pelos calendários. Uma tabela
        mostra, para cada atleta, os treinos feitos em relação aos planejados, o
        volume, a aderência e o condicionamento, a fadiga e a forma. Acima dela,
        uma lista curta do que merece um olhar hoje: dor relatada depois de um
        treino, com o local e a intensidade; nenhuma atividade há vários dias;
        mensagens que você não leu.
      </p>
      <p>
        Adicione alertas nas métricas que importam para você, como uma
        frequência cardíaca de repouso que sobe. Depois, abra só os atletas
        dessa lista. Na maioria das segundas, são três ou quatro pessoas em
        vinte.
      </p>
      <h2>Pergunte em vez de adivinhar</h2>
      <p>
        Os números dizem o que aconteceu, não como foi. Um questionário curto
        enviado toda semana (fadiga, sono, estresse, como foi a semana) capta o
        que um relógio nunca registra: um emprego novo, um filho doente, um
        joelho que dói na descida. Monte-o uma vez a partir de um modelo,
        envie-o toda semana pelo calendário deles e leia as respostas ao lado do
        treino.{' '}
        <Link href="/pt-br/features/athlete-questionnaires">
          Como funcionam os questionários para atletas
        </Link>
        .
      </p>
      <h2>Leia nove dias em trinta segundos</h2>
      <p>
        Quando você abre um atleta que não olha há algum tempo, peça um resumo:
        o que correu bem, o que precisa de você, o que você poderia fazer. Ele
        lê os treinos, as respostas e os comentários desde a sua última visita.
        Embaixo de um comentário, você pode pedir um rascunho de resposta que
        parte das palavras do atleta. Você edita e envia: nada é enviado por
        você. Esses assistentes do treinador vêm com os planos Coach;{' '}
        <Link href="/pt-br/features/ai-coach">
          o que eles leem e o que nunca fazem
        </Link>
        .
      </p>
      <h2>Planeje uma vez para vários atletas</h2>
      <p>
        Vinte atletas raramente precisam de vinte semanas diferentes. Escreva um
        treino ou uma semana uma vez, em porcentagens do limiar, da VAM ou do
        FTP, e copie para vários atletas: cada um recebe nas próprias zonas, e
        você vê quem não tem limiar antes de o treino chegar. Se você escreve
        suas semanas em uma nota ou planilha, cole o texto ou uma captura de
        tela no calendário e confira os treinos que ele cria.
      </p>
      <p>
        Os treinos vão para os relógios Garmin, COROS ou Suunto dos atletas.
        Você para de responder &quot;qual era o ritmo mesmo?&quot; no sábado de
        manhã.
      </p>
      <h2>Sexta: feche o ciclo</h2>
      <p>
        Quinze minutos na sexta: responda aos comentários de treino ainda
        abertos, guarde como nota do treinador o que um atleta disse de passagem
        e confira se a próxima semana está planejada para todos. Na segunda, a
        visão geral recomeça com uma lista limpa.
      </p>
      <h2>Quanto custa</h2>
      <p>
        Seus atletas não pagam nada. Você treina {p.free} atletas de graça. O
        Coach custa {p.coachYear} por ano para até {p.coach} atletas, o Coach
        Pro {p.coachProYear} por ano sem limite de atletas, e o primeiro plano
        Coach não cobra nada por {p.days} dias. Um preço fixo, nunca por atleta:
        detalhes na <Link href="/pt-br/coaches">página para treinadores</Link>,
        e{' '}
        <Link href="/pt-br/compare/coach-pricing">
          quanto custam outros softwares de treinamento para a mesma equipe
        </Link>
        .
      </p>
    </div>
  );
}

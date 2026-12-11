import { TrackedLink } from '@/components/site/tracked-link';
import { migrationHelpUrl } from '@/lib/links';
import Link from 'next/link';

import { PLACEMENT, articlePrices } from './prices';

export function ContentPtBr() {
  const p = articlePrices('pt-br');
  return (
    <div>
      <p>
        Trocar de ferramenta com 20 atletas assusta por um motivo simples:
        ninguém pode perder um treino. Aqui está um plano em dois dias, baseado
        no que a importação do OpenAthlete faz de verdade, com o que leva tempo
        e o que não leva.
      </p>
      <h2>Antes de começar: não corte nada</h2>
      <p>
        Mantenha a ferramenta antiga aberta até domingo à noite. No
        TrainingPeaks, a exportação em massa é um recurso Premium: exporte antes
        do fim da assinatura. Seus atletas continuam treinando durante a
        mudança, e uma exportação mais recente importada depois não cria nada em
        dobro.
      </p>
      <h2>Sábado de manhã: sua biblioteca</h2>
      <p>
        Crie sua conta de treinador, de graça, e abra Configurações &gt;
        Conectores &gt; Importar de outra plataforma. Importe primeiro só para a
        sua biblioteca: seus treinos estruturados chegam com os alvos,
        organizados em pastas.
      </p>
      <p>
        Do TrainingPeaks, envie os treinos exportados em .zwo, .fit, .erg ou
        .mrc. Do intervals.icu, basta uma chave de API. Nolio e Final Surge
        exportam um treino por vez: comece pelos vinte que você mais reutiliza.
        Os detalhes por plataforma:{' '}
        <Link href="/pt-br/switch/trainingpeaks">TrainingPeaks</Link>,{' '}
        <Link href="/pt-br/switch/intervals-icu">intervals.icu</Link>,{' '}
        <Link href="/pt-br/switch/nolio">Nolio</Link>,{' '}
        <Link href="/pt-br/switch/final-surge">Final Surge</Link>.
      </p>
      <h2>Sábado à tarde: os convites</h2>
      <p>
        Cole sua lista de endereços ou compartilhe seu link de convite. Um
        atleta sem conta recebe um link de cadastro; quem já tem conta aceita
        com um clique. Diga duas coisas a eles: não pagam nada e mantêm o
        histórico.
      </p>
      <h2>Sábado à noite: os relógios</h2>
      <p>
        Cada atleta conecta o relógio e o Strava. O Strava traz todo o
        histórico, Garmin e Suunto os últimos 30 dias. O COROS também envia todo
        o histórico, mas 50 arquivos por dia: alguns anos levam vários dias para
        chegar. Recordes e carga de treino são recalculados a partir daí.
      </p>
      <h2>Domingo: os calendários</h2>
      <p>
        Do TrainingPeaks, é uma exportação por atleta, uns dez minutos cada:
        conte de três a quatro horas para vinte atletas. Escolha o atleta ao
        importar. Os treinos planejados, passados e futuros, chegam nos mesmos
        dias, com os comentários. Cada importação mostra uma prévia antes de
        criar qualquer coisa e se desfaz com um clique.
      </p>
      <p>
        Do intervals.icu, um identificador por atleta. Do Nolio ou do Final
        Surge não há calendário para importar: planeje a próxima semana a partir
        da sua biblioteca, arrastando os treinos para o calendário de cada um.
      </p>
      <p>
        No domingo à noite, confira um treino de segunda-feira em um relógio: os
        treinos planejados vão para Garmin, COROS e Suunto. Atletas com Polar
        acompanham seus treinos no calendário.
      </p>
      <h2>Quanto custa</h2>
      <p>
        Seus atletas não pagam nada. Para você, {p.free} atletas são grátis. No
        sexto, o Coach começa sozinho por {p.days} dias, sem cartão, até{' '}
        {p.coach} atletas. Para vinte, é preciso o Coach Pro: {p.coachProYear}{' '}
        por ano, sem limite de atletas. Assine antes de convidar o décimo sexto.
        É um preço fixo, nunca por atleta. Preços conferidos em 11 de dezembro
        de 2026; os detalhes estão na{' '}
        <Link href="/pt-br/coaches">página para treinadores</Link>.
      </p>
      <h2>Você não está sozinho na mudança</h2>
      <p>
        Uma exportação que não colabora, uma equipe inteira para trazer?{' '}
        <TrackedLink
          href={migrationHelpUrl(PLACEMENT)}
          event="cta_clicked"
          properties={{ placement: PLACEMENT, cta: 'migration_help' }}
        >
          Faça a mudança com a gente
        </TrackedLink>
        . Você envia sua exportação, e nós preparamos sua biblioteca e os
        convites.
      </p>
    </div>
  );
}

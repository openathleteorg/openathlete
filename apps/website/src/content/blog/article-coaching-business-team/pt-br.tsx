import Link from 'next/link';

import { ORGANISATION_PILOT } from '@openathlete/shared';

export function ContentPtBr() {
  return (
    <div>
      <p>
        Uma assessoria com oito treinadores não é oito treinadores. Atletas
        mudam de treinador, alguém cobre as férias, um treinador-chefe revisa os
        planos, e o atleta se inscreve no seu site, não no de um fornecedor de
        software. A maioria dos softwares de treinamento é feita para um
        treinador e seus atletas, e depois vendida por assento. Veja o que
        conferir ao escolher um para uma equipe.
      </p>
      <h2>Você precisa mesmo de uma organização?</h2>
      <p>
        Se cada treinador mantém os próprios atletas, os próprios preços e o
        próprio nome, não precisa: cada um assina o próprio plano Coach, e sai
        mais barato. Um clube de corrida ou de triathlon que compartilha treinos
        entre os membros tem o próprio plano Club. Uma organização é para uma
        equipe cujos treinadores compartilham atletas, uma marca e um
        faturamento.
      </p>
      <h2>1. Papéis que combinam com o seu jeito de trabalhar</h2>
      <p>
        Proprietários, administradores, treinadores e assistentes não fazem o
        mesmo trabalho. Confira se um treinador pode acompanhar qualquer atleta
        da empresa, se um assistente vê só os atletas dos seus grupos e se
        passar um atleta para outro treinador mantém todo o histórico dele.
      </p>
      <h2>2. Um preço por atletas, não por treinador</h2>
      <p>
        O preço por assento pune quem contrata. Procure um preço definido pelo
        número de atletas, com treinadores e assistentes sem custo extra, para
        que contratar um treinador de meio período na primavera não mude a
        fatura. E seus atletas não devem precisar de uma assinatura própria para
        receber os treinos no relógio.
      </p>
      <h2>3. Sua marca e o seu faturamento</h2>
      <p>
        Seus atletas compram o seu acompanhamento, não uma ferramenta. Pergunte
        se eles podem abrir a plataforma no seu endereço, com o seu nome e as
        suas cores, e se uma inscrição paga no seu site pode abrir a conta deles
        e vinculá-los ao treinador. No OpenAthlete, a ligação com o faturamento
        usa a API documentada que nossos próprios apps usam; a marca própria
        ainda não está pronta e está prevista com as primeiras organizações
        durante a implantação. Faça a mesma pergunta a todo fornecedor: o que
        funciona hoje, e o que é promessa?
      </p>
      <h2>4. Onde ficam os dados, e como saem</h2>
      <p>
        Você guarda dados de saúde de dezenas de pessoas. Saiba onde ficam os
        servidores (o OpenAthlete roda na OVHcloud, na França, com backups
        criptografados em outro provedor), leia os termos de tratamento de dados
        e confira se a empresa inteira pode exportar seus dados em um único
        arquivo. Uma ferramenta da qual você não pode sair é uma ferramenta que
        pode subir os preços.
      </p>
      <h2>5. Uma mudança que não interrompe o treino</h2>
      <p>
        A parte difícil de trocar não é a ferramenta nova, são os dados antigos.
        O histórico vem do TrainingPeaks, intervals.icu, Strava e Garmin; as
        bibliotecas de treinos, do intervals.icu e de arquivos de treino. Para
        uma equipe inteira, peça ajuda com as exportações e a lista de convites.{' '}
        <Link href="/pt-br/blog/migrate-coaching-team-in-a-weekend">
          Como um treinador levou 20 atletas em um fim de semana
        </Link>
        .
      </p>
      <h2>Teste primeiro com dois treinadores</h2>
      <p>
        Não mude a empresa inteira de uma vez. Comece com um piloto de{' '}
        {ORGANISATION_PILOT.days} dias com {ORGANISATION_PILOT.coaches}{' '}
        treinadores e seus atletas, e decida com semanas reais na bagagem.
        Preços públicos, o que funciona hoje e o que está previsto estão na{' '}
        <Link href="/pt-br/organisations">página Organisation</Link>.
      </p>
    </div>
  );
}

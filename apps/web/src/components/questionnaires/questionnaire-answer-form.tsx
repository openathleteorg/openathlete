import { useSubmitQuestionnaireAnswersMutation } from '@/api/questionnaire';
import { Button } from '@/components/ui/button';
import { useIsMobile } from '@/hooks/use-mobile';
import { m } from '@/paraglide/messages';
import { hapticSelection } from '@/utils/haptics';
import { cn } from '@/utils/shadcn';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import {
  type AnswerError,
  type AnswerInput,
  QUESTION_TYPE,
  type Question,
  type QuestionnaireForm,
  checkAnswers,
} from '@openathlete/shared';

import { emptyAnswer } from './answer-format';
import { QuestionField } from './question-field';
import {
  questionnaireErrorCode,
  questionnaireErrorMessage,
} from './questionnaire-errors';

interface P {
  form: QuestionnaireForm;
  /** Placed by the athlete for themselves: no coach reads it */
  forSelf?: boolean;
  onDone?: () => void;
}

const answersInOneTap = (question: Question, value: AnswerInput) =>
  value.valueNumber !== null &&
  (question.type === QUESTION_TYPE.YES_NO ||
    (question.type === QUESTION_TYPE.SCALE &&
      question.config.display === 'BUTTONS'));

/**
 * The athlete answers, or changes their answers while they still may. The
 * same checks run here and in the API, so a refusal shows on its question.
 */
export function QuestionnaireAnswerForm({ form, forSelf, onDone }: P) {
  const { questions, occurrence } = form;
  const [values, setValues] = useState<Record<number, AnswerInput>>(() =>
    Object.fromEntries(
      questions.map((question) => [
        question.questionId,
        {
          ...emptyAnswer(question.questionId),
          ...occurrence.answers.find(
            (answer) => answer.questionId === question.questionId,
          ),
        },
      ]),
    ),
  );
  const [errors, setErrors] = useState<Record<number, AnswerError>>({});
  const submit = useSubmitQuestionnaireAnswersMutation();
  const editing = occurrence.answeredAt !== null;
  // On a phone, one question at a time: a daily check-in is a few taps
  const isMobile = useIsMobile();
  const stepped = isMobile && !editing && questions.length > 1;
  const [step, setStep] = useState(0);
  const lastStep = !stepped || step === questions.length - 1;
  const advance = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(advance.current), []);
  const goTo = (next: number) => {
    clearTimeout(advance.current);
    setStep(Math.max(0, Math.min(questions.length - 1, next)));
  };
  const shown = stepped ? questions.slice(step, step + 1) : questions;

  const onNext = () => {
    const { questionId } = questions[step];
    const error = checkAnswers(questions, Object.values(values)).errors[
      questionId
    ];
    if (error) setErrors((current) => ({ ...current, [questionId]: error }));
    else goTo(step + 1);
  };

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!lastStep) {
      onNext();
      return;
    }
    const answers = Object.values(values);
    const checked = checkAnswers(questions, answers);
    setErrors(checked.errors);
    const firstError = questions.find(
      (question) => checked.errors[question.questionId],
    );
    if (firstError && stepped) {
      setStep(questions.indexOf(firstError));
      return;
    }
    if (firstError) {
      document
        .querySelector(`[data-question="${firstError.questionId}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    submit.mutate(
      { eventId: occurrence.eventId, body: { answers: checked.answers } },
      {
        onSuccess: () => {
          toast.success(
            editing || forSelf
              ? m.questionnaire_answers_updated()
              : m.questionnaire_answers_sent(),
          );
          onDone?.();
        },
        onError: (error) => {
          // The API saw what the form could not: show it on the questions
          if (questionnaireErrorCode(error) === 'INVALID_ANSWERS') {
            const data = (
              error as { response?: { data?: { errors?: unknown } } }
            ).response?.data?.errors;
            if (data && typeof data === 'object') {
              setErrors(data as Record<number, AnswerError>);
            }
          }
          toast.error(
            questionnaireErrorMessage(error) ??
              m.questionnaire_answers_failed(),
          );
        },
      },
    );
  };

  return (
    <form onSubmit={onSubmit} className="space-y-6" noValidate>
      {stepped && (
        <div
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={questions.length}
          aria-valuenow={step + 1}
          aria-label={m.questionnaire_step({
            step: step + 1,
            total: questions.length,
          })}
          className="flex gap-1"
          data-questionnaire-steps
        >
          {questions.map((question, index) => (
            <span
              key={question.questionId}
              className={cn(
                'h-1 flex-1 rounded-full transition-colors duration-(--motion-base)',
                index <= step ? 'bg-primary' : 'bg-secondary',
              )}
            />
          ))}
        </div>
      )}
      {shown.map((question) => (
        <QuestionField
          key={question.questionId}
          large={stepped}
          question={question}
          value={values[question.questionId]}
          error={errors[question.questionId]}
          disabled={submit.isPending}
          onChange={(value) => {
            setValues((current) => ({
              ...current,
              [question.questionId]: value,
            }));
            if (errors[question.questionId]) {
              setErrors(({ [question.questionId]: _fixed, ...rest }) => rest);
            }
            if (!stepped) return;
            clearTimeout(advance.current);
            // One tap answers these: on to the next, once it was seen
            if (!lastStep && answersInOneTap(question, value)) {
              hapticSelection();
              advance.current = setTimeout(() => goTo(step + 1), 260);
            }
          }}
        />
      ))}
      <div className="flex gap-2">
        {stepped && step > 0 && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => goTo(step - 1)}
          >
            {m.ui_back()}
          </Button>
        )}
        <Button
          type="submit"
          className="flex-1 sm:flex-none"
          size="lg"
          isLoading={submit.isPending}
        >
          {!lastStep
            ? m.questionnaire_next()
            : editing
              ? m.questionnaire_update_answers()
              : m.questionnaire_submit()}
        </Button>
      </div>
    </form>
  );
}

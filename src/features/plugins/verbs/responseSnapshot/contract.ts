import type { PrimitiveContract } from '../contractTypes';

export const contract: PrimitiveContract = {
  name: 'responseSnapshot',
  sinceEngine: '2.4.2',
  semantic: ['assistantTurn'],
  params: {
    body: {
      type: 'selector',
      required: true,
      description: 'Rendered answer text inside each assistant turn.',
    },
    streaming: {
      type: 'selector',
      required: true,
      description: 'Indicator inside the turn while the answer is streaming.',
    },
    withdrawn: {
      type: 'selector',
      required: true,
      description: 'Notice replacing a withdrawn answer.',
    },
    complete: {
      type: 'selector',
      required: true,
      description: 'Footer marking the end of an ordinary answer.',
    },
  },
  settings: {},
  description:
    'Show a temporary plain-text snapshot below an explicit withdrawal notice, limited to text rendered during this turn in the current conversation.',
};

import { stockOwnerProcedure } from '@/lib/trpc/procedures';
import serverConfig from '@/server.config';

import getActivationState from '../data/getActivationState';
import getMembershipTerms from '../data/getMembershipTerms';
import getTermsAcceptance from '../data/getTermsAcceptance';

/** What "Activate your cellar" needs to show: what is missing, and the terms */
const memberGetActivation = stockOwnerProcedure.query(async ({ ctx }) => {
  const [state, terms, acceptance] = await Promise.all([
    getActivationState(ctx.partner.id),
    getMembershipTerms(ctx.partner.id),
    getTermsAcceptance(ctx.partner.id),
  ]);

  /*
    The holder's identity and card details are the holder's alone: a viewer or
    manager of a shared cellar sees what is missing, not the ID number or card
    (as memberGetProfile and the identity route already do).
  */
  const isHolder = ctx.cellarRole === 'holder';

  return {
    isGated: state.isGated,
    isActivated: state.isActivated,
    missing: state.missing,
    status: state.membership?.status ?? null,
    cardLast4: isHolder ? (state.membership?.cardLast4 ?? null) : null,
    documentTypes: isHolder ? state.documentTypes : [],
    eidNumber: isHolder ? state.eidNumber : null,
    terms,
    /** Accepted when opening the cellar; activation then only confirms the fee */
    hasAcceptedTerms: acceptance.acceptedCurrent,
    /** 'invoice': billed through Zoho Books; 'card': Zoho Billing's payment page */
    billingMode: serverConfig.cellarBillingMode,
  };
});

export default memberGetActivation;

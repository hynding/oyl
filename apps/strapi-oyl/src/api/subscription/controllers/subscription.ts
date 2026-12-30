import { personalController } from '../../../utils/personal-controller'

/** Owner-scoped vault collection (see personalController). */
export default personalController('api::subscription.subscription', ['name', 'amount', 'cadence', 'anchor', 'renewedThrough', 'category', 'accountId'])

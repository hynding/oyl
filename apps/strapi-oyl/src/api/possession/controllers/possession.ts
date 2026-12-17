import { personalController } from '../../../utils/personal-controller'

/** Owner-scoped vault collection (see personalController). */
export default personalController('api::possession.possession', ['name', 'location', 'warrantyUntil', 'purchasePrice', 'purchasedOn'])

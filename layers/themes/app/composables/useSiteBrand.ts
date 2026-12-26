import { siteBrand } from '../../shared/utils/siteBrand'

/** The platform's brand on a page (#870, D355): `name` where there is room, `short` where there isn't */
export const useSiteBrand = () => siteBrand(useRuntimeConfig().public)

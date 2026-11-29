import { repository } from '../../../../package.json';

export const exportRepositoryUrl = repository.url.replace(/\.git$/, '');

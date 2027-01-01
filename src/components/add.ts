import { createContext, useContext } from 'react';
import type { ContentType } from '../db/types';

export const AddContext = createContext<(type?: ContentType, query?: string) => void>(() => {});
/** Ara ve ekle sayfasını her yerden açar. */
export const useAdd = () => useContext(AddContext);

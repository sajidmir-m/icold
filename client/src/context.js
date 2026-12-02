import { createContext, useContext } from 'react';
export const Ctx = createContext(null);
export const useMe = () => useContext(Ctx);
export const ROLE_LABEL = { admin: 'Admin', operations: 'Operations', sales: 'Sales Manager', installation: 'Installation Manager', accounts: 'Accounts' };

import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api from '../services/api';

/** Persist a session returned by login / signup / refresh. */
export const storeSession = (data: { accessToken: string; user: any; tenant?: any }) => {
  localStorage.setItem('accessToken', data.accessToken);
  localStorage.setItem('user', JSON.stringify(data.user));
  if (data.tenant) localStorage.setItem('tenant', JSON.stringify(data.tenant));
};

const clearSession = () => {
  localStorage.removeItem('accessToken');
  localStorage.removeItem('user');
  localStorage.removeItem('tenant');
};

export const login = createAsyncThunk('auth/login', async ({ email, password }: { email: string; password: string }, { rejectWithValue }) => {
  try {
    const res = await api.post('/auth/login', { email, password });
    storeSession(res.data);
    return res.data.user;
  } catch (err) {
    // No response at all means the request never reached the API (backend down,
    // proxy misconfigured) — say so instead of a bare "Login failed".
    if (!err?.response) {
      return rejectWithValue('Cannot reach the server. Make sure the API is running, then try again.');
    }
    return rejectWithValue(err.response?.data?.error || 'Login failed');
  }
});

export interface SignupPayload {
  workshopName: string;
  name: string;
  email: string;
  phone?: string;
  city?: string;
  password: string;
}

export const signup = createAsyncThunk('auth/signup', async (payload: SignupPayload, { rejectWithValue }) => {
  try {
    const res = await api.post('/auth/signup', payload);
    storeSession(res.data);
    return res.data.user;
  } catch (err) {
    if (!err?.response) {
      return rejectWithValue('Cannot reach the server. Please try again.');
    }
    const fields = err.response?.data?.errors;
    return rejectWithValue(
      (Array.isArray(fields) && fields[0]?.message) || err.response?.data?.error || 'Sign up failed'
    );
  }
});

type RejectValue = (value: any) => any;

export const logout = createAsyncThunk('auth/logout', async () => {
  try {
    await api.post('/auth/logout');
  } catch (e) {
    // ignore network errors on logout
  } finally {
    clearSession();
  }
});

export const fetchMe = createAsyncThunk(
  'auth/me',
  async (_, { rejectWithValue }: { rejectWithValue: RejectValue }) => {
    try {
      const res = await api.get('/auth/me');
      localStorage.setItem('user', JSON.stringify(res.data.user));
      if (res.data.tenant) localStorage.setItem('tenant', JSON.stringify(res.data.tenant));
      return { user: res.data.user, tenant: res.data.tenant || null };
    } catch (err: any) {
      return rejectWithValue(err?.response?.data?.error || 'Session expired');
    }
  }
);

const readStored = (key: string) => {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
};
const storedUser = readStored('user');

const authSlice = createSlice({
  name: 'auth',
  initialState: {
    user: storedUser,
    /** The signed-in user's workshop: name, plan, trial end, access level. */
    tenant: readStored('tenant'),
    isAuthenticated: !!localStorage.getItem('accessToken') && !!storedUser,
    loading: false,
    error: null,
  },
  reducers: {
    clearError: (state) => {
      state.error = null;
    },
    setUnauthenticated(state) {
      state.user = null;
      state.tenant = null;
      state.isAuthenticated = false;
    },
    setTenant(state, action) {
      state.tenant = action.payload;
    },
    /** Fresh user (permissions, must-change flag) from /auth/me or a 403. */
    setUser(state, action) {
      state.user = action.payload;
      if (action.payload) localStorage.setItem('user', JSON.stringify(action.payload));
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(login.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(login.fulfilled, (state, action) => {
        state.loading = false;
        state.user = action.payload;
        state.tenant = readStored('tenant');
        state.isAuthenticated = true;
      })
      .addCase(signup.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(signup.fulfilled, (state, action) => {
        state.loading = false;
        state.user = action.payload;
        state.tenant = readStored('tenant');
        state.isAuthenticated = true;
      })
      .addCase(signup.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })
      .addCase(login.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })
      .addCase(logout.fulfilled, (state) => {
        state.user = null;
        state.tenant = null;
        state.isAuthenticated = false;
      })
      .addCase(fetchMe.fulfilled, (state, action) => {
        state.user = action.payload.user;
        state.tenant = action.payload.tenant;
        state.isAuthenticated = true;
      })
      .addCase(fetchMe.rejected, (state) => {
        state.user = null;
        state.tenant = null;
        state.isAuthenticated = false;
      });
  },
});

export const { clearError, setUnauthenticated, setTenant, setUser } = authSlice.actions;
export default authSlice.reducer;

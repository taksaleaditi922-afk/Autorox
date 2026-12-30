import { createTheme, responsiveFontSizes } from '@mui/material/styles';

declare module '@mui/material/styles' {
  interface Palette {
    accent: Palette['primary'];
  }
  interface PaletteOptions {
    accent?: PaletteOptions['primary'];
  }
  interface TypeBackground {
    subtle: string;
  }
  interface TypeText {
    muted: string;
  }
}

// Brand tokens, shared with globals.css and the layout.
export const tokens = {
  primary: '#075ca6',
  primaryDark: '#06487f',
  primaryDeep: '#093761',
  primaryLight: '#edf5ff',
  accent: '#c65300',
  ink: '#132b45',
  muted: '#60748a',
  line: '#e4ebf3',
  canvas: '#f5f8fc',
  tableHead: '#f5f9fd',
  tableHeadText: '#667d94',
  cardShadow: '0 12px 35px rgba(20,58,91,.055)',
  primaryGradient: 'linear-gradient(135deg, #0870bd 0%, #07518e 100%)',
  navyGradient: 'linear-gradient(160deg, #093761 0%, #075ca6 60%, #0870bd 100%)',
};

const headingFont = "'Manrope', 'DM Sans', system-ui, sans-serif";

let theme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: tokens.primary, light: '#2b7cc4', dark: tokens.primaryDark, contrastText: '#ffffff' },
    secondary: { main: tokens.accent, light: '#ff7a1f', dark: '#9e4200', contrastText: '#ffffff' },
    accent: { main: tokens.accent, light: '#fff1e6', dark: '#9e4200', contrastText: '#ffffff' },
    success: { main: '#13865b', light: '#e3f6ee', dark: '#0d6645' },
    warning: { main: '#c98200', light: '#fff5df', dark: '#9c6500' },
    error: { main: '#cf3b3b', light: '#fdeaea', dark: '#a82a2a' },
    info: { main: tokens.primary, light: tokens.primaryLight, dark: tokens.primaryDark },
    background: { default: tokens.canvas, paper: '#ffffff', subtle: '#f0f5fb' },
    text: { primary: tokens.ink, secondary: tokens.muted, muted: '#8ea0b3' },
    divider: tokens.line,
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: "'DM Sans', 'Segoe UI', system-ui, -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif",
    h1: { fontFamily: headingFont, fontWeight: 800, letterSpacing: '-0.03em', fontSize: '2.5rem' },
    h2: { fontFamily: headingFont, fontWeight: 800, letterSpacing: '-0.025em', fontSize: '2rem' },
    h3: { fontFamily: headingFont, fontWeight: 800, letterSpacing: '-0.02em', fontSize: '1.7rem' },
    h4: { fontFamily: headingFont, fontWeight: 800, letterSpacing: '-0.015em', fontSize: '1.45rem' },
    h5: { fontFamily: headingFont, fontWeight: 800, letterSpacing: '-0.01em', fontSize: '1.25rem' },
    h6: { fontFamily: headingFont, fontWeight: 700, fontSize: '1.05rem' },
    subtitle1: { fontWeight: 600, fontSize: '1rem', lineHeight: 1.6 },
    subtitle2: { fontWeight: 600, fontSize: '0.9rem', lineHeight: 1.55 },
    body1: { lineHeight: 1.65, fontSize: '0.95rem' },
    body2: { lineHeight: 1.55, fontSize: '0.875rem' },
    caption: { lineHeight: 1.45, fontSize: '0.8rem' },
    overline: { fontWeight: 700, fontSize: '0.7rem', letterSpacing: '0.1em' },
    button: { textTransform: 'none', fontWeight: 700, letterSpacing: '0.005em', fontSize: '0.9rem' },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: { scrollbarWidth: 'thin', scrollbarColor: '#c5d3e2 transparent' },
      },
    },
    MuiButton: {
      defaultProps: { size: 'medium', disableElevation: true },
      styleOverrides: {
        root: {
          borderRadius: 10,
          padding: '8px 18px',
          transition: 'background 0.2s ease, box-shadow 0.2s ease, transform 0.15s ease',
          '&:hover': { transform: 'translateY(-1px)' },
        },
        containedPrimary: {
          background: tokens.primaryGradient,
          boxShadow: '0 6px 16px rgba(7,92,166,.18)',
          '&:hover': { background: 'linear-gradient(135deg, #07518e 0%, #06487f 100%)', boxShadow: '0 8px 22px rgba(7,92,166,.26)' },
        },
        containedSecondary: {
          background: 'linear-gradient(135deg, #e0650a 0%, #c65300 100%)',
          '&:hover': { background: 'linear-gradient(135deg, #c65300 0%, #9e4200 100%)' },
        },
        outlined: { borderColor: '#cfdceb', '&:hover': { borderColor: tokens.primary, backgroundColor: tokens.primaryLight } },
        text: { padding: '6px 12px' },
        sizeSmall: { padding: '5px 12px', fontSize: '0.84rem' },
      },
    },
    MuiPaper: {
      styleOverrides: {
        rounded: { borderRadius: 16 },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          borderRadius: 16,
          border: `1px solid ${tokens.line}`,
          boxShadow: tokens.cardShadow,
          transition: 'box-shadow 0.2s ease, border-color 0.2s ease',
          '&:hover': { boxShadow: '0 16px 40px rgba(20,58,91,.08)' },
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { fontWeight: 700, borderRadius: 999, padding: '2px 8px', height: 'auto', fontSize: '0.78rem' },
        sizeSmall: { height: 24, fontSize: '0.72rem' },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 10,
          backgroundColor: '#fff',
          fontSize: '0.92rem',
          '& .MuiOutlinedInput-notchedOutline': { borderColor: '#d6e1ec' },
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#a9c1da' },
          '&.Mui-focused': { boxShadow: '0 0 0 3px rgba(7,92,166,.12)' },
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: { borderRadius: 18, boxShadow: '0 30px 70px rgba(9,55,97,.22)' },
      },
    },
    MuiDialogTitle: {
      styleOverrides: { root: { fontFamily: headingFont, fontWeight: 800 } },
    },
    MuiMenu: {
      styleOverrides: {
        paper: { borderRadius: 12, border: `1px solid ${tokens.line}`, boxShadow: '0 16px 40px rgba(20,58,91,.12)' },
      },
    },
    MuiAppBar: {
      styleOverrides: {
        root: {
          background: 'rgba(255,255,255,.86)',
          backdropFilter: 'blur(14px)',
          color: tokens.ink,
          boxShadow: `0 1px 0 ${tokens.line}`,
        },
      },
    },
    MuiDrawer: {
      styleOverrides: {
        paper: {
          borderRight: `1px solid ${tokens.line}`,
          background: 'rgba(255,255,255,.92)',
          backdropFilter: 'blur(16px)',
          boxShadow: 'none',
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: { padding: '12px 16px', borderBottom: '1px solid #edf2f7', fontSize: '0.875rem' },
        head: {
          fontWeight: 700,
          backgroundColor: tokens.tableHead,
          color: tokens.tableHeadText,
          fontSize: '0.74rem',
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
          borderBottom: `1px solid ${tokens.line}`,
        },
      },
    },
    MuiTableRow: {
      styleOverrides: {
        root: { transition: 'background-color 0.15s ease', '&:hover': { backgroundColor: '#f7fafe !important' } },
      },
    },
    MuiTooltip: {
      styleOverrides: { tooltip: { borderRadius: 8, fontSize: '0.78rem', padding: '5px 10px', backgroundColor: tokens.ink } },
    },
    MuiSvgIcon: {
      styleOverrides: { root: { fontSize: '20px' } },
    },
    MuiTab: {
      styleOverrides: { root: { textTransform: 'none', fontWeight: 700, fontSize: '0.92rem', minHeight: 44 } },
    },
    MuiTabs: {
      styleOverrides: { root: { minHeight: 44 }, indicator: { height: 3, borderRadius: '3px 3px 0 0' } },
    },
    MuiAlert: {
      styleOverrides: { root: { borderRadius: 12, fontSize: '0.875rem' } },
    },
    MuiListItemButton: {
      styleOverrides: { root: { borderRadius: 10 } },
    },
  },
});

theme = responsiveFontSizes(theme);
export default theme;

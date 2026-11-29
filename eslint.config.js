// Configuration ESLint (npm run lint) : erreurs réelles uniquement (identifiants inconnus, variables inutilisées)
import globals from 'globals'

export default [
  { ignores: ['node_modules/**', 'data/**', 'auth/**'] },
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node } },
    rules: {
      'no-undef': 'error',
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
    },
  },
]

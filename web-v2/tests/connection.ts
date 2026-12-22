export function integrationInputs(env: NodeJS.ProcessEnv) {
  if (env.RG_V2_TEST_TARGET !== 'disposable-loopback')
    throw Error('Select a disposable loopback target before starting the integration suite.')
  const key = env.RG_V2_LOCAL_KEY
  if (!key || key === 'sb_publishable_mock') throw Error('A real local public API key is required.')
  if (!/^sb_publishable_[A-Za-z0-9_-]{15,}$/.test(key)) {
    let anon = false
    try {
      const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString())
      anon = key.split('.').length === 3 && payload.role === 'anon' && !payload.ref
    } catch {}
    if (!anon) throw Error('Only a local public key is allowed.')
  }
  function account(slot: string) {
    const email = env['RG_V2_TEST_EMAIL_' + slot]
    const password = env['RG_V2_TEST_PASSWORD_' + slot]
    if (!email || !password || !/^[-a-z0-9._+]+@example\.test$/i.test(email))
      throw Error('Provide two disposable example.test accounts.')
    return { email, password }
  }
  const accounts = [account('A'), account('B')]
  if (accounts[0].email.toLowerCase() === accounts[1].email.toLowerCase())
    throw Error('Use distinct owners.')
  return { key, accounts }
}

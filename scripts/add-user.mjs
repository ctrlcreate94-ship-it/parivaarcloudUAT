import 'dotenv/config'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const usersPath = path.resolve(process.env.USERS_FILE || path.join(root, 'data', 'users.json'))

function prompt(label, hidden = false) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    throw new Error('Run this command in an interactive terminal so the password can be entered privately.')
  }
  process.stdout.write(label)
  process.stdin.setRawMode(true)
  process.stdin.resume()
  return new Promise((resolve, reject) => {
    let value = ''
    const finish = (error) => {
      process.stdin.removeListener('data', onData)
      process.stdin.setRawMode(false)
      process.stdout.write('\n')
      if (error) reject(error)
      else resolve(value)
    }
    const onData = (buffer) => {
      for (const character of buffer.toString('utf8')) {
        if (character === '\u0003') return finish(new Error('Cancelled.'))
        if (character === '\r' || character === '\n') return finish()
        if (character === '\u0008' || character === '\u007f') {
          const characters = Array.from(value)
          if (characters.length) {
            characters.pop()
            value = characters.join('')
            process.stdout.write('\b \b')
          }
          continue
        }
        if (character < ' ' || character === '\u007f') continue
        value += character
        process.stdout.write(hidden ? '*' : character)
      }
    }
    process.stdin.on('data', onData)
  })
}

try {
  const resetPassword = process.argv.includes('--reset-password')
  const username = (await prompt(`${resetPassword ? 'Studio' : 'New studio'} username: `)).trim()
  if (!username || username.length > 64) throw new Error('Username must contain 1 to 64 characters.')
  const password = await prompt('New password (minimum 5 characters): ', true)
  if (password.length < 5 || password.length > 1000) throw new Error('Password must contain 5 to 1000 characters.')
  const confirmation = await prompt('Confirm password: ', true)
  if (password !== confirmation) throw new Error('Passwords do not match.')

  let users = []
  try {
    const parsed = JSON.parse(await fs.readFile(usersPath, 'utf8'))
    if (!parsed || !Array.isArray(parsed.users)) throw new Error('Users file must contain a users array.')
    users = parsed.users
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const usernames = new Set()
  for (const user of users) {
    if (
      !user ||
      typeof user.username !== 'string' ||
      !user.username.trim() ||
      user.username !== user.username.trim() ||
      user.username.length > 64 ||
      Object.keys(user).length !== 3 ||
      typeof user.salt !== 'string' ||
      !/^[a-f0-9]{32}$/i.test(user.salt) ||
      typeof user.passwordHash !== 'string' ||
      !/^[a-f0-9]{128}$/i.test(user.passwordHash) ||
      usernames.has(user.username.toLowerCase())
    ) {
      throw new Error('Users file contains an invalid or duplicate user record.')
    }
    usernames.add(user.username.toLowerCase())
  }
  const existingUserIndex = users.findIndex((user) => user.username.toLowerCase() === username.toLowerCase())
  if (resetPassword && existingUserIndex === -1) {
    throw new Error('That username does not exist in the users file.')
  }
  if (!resetPassword && existingUserIndex !== -1) throw new Error('That username already exists.')

  const salt = crypto.randomBytes(16).toString('hex')
  const userRecord = { username: resetPassword ? users[existingUserIndex].username : username, salt, passwordHash: crypto.scryptSync(password, salt, 64).toString('hex') }
  if (resetPassword) users[existingUserIndex] = userRecord
  else users.push(userRecord)
  await fs.mkdir(path.dirname(usersPath), { recursive: true })
  const tempPath = `${usersPath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
  await fs.writeFile(tempPath, `${JSON.stringify({ users }, null, 2)}\n`, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
  await fs.rename(tempPath, usersPath)
  console.log(`${resetPassword ? 'Updated password for' : 'Added'} ${userRecord.username} ${resetPassword ? 'in' : 'to'} ${usersPath}.`)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}

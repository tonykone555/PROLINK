const handler=require('./promoter-auth');
module.exports=(req,res)=>{req.query={...req.query,action:'callback'};return handler(req,res)};
